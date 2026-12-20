import crypto from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { summarise } from './lib/ai.js';
import { extract, fetchAndExtract } from './lib/extract.js';
import { parseExport } from './lib/import.js';
import { makeThumb } from './lib/thumbs.js';
import { analyseVideo, isInstagram } from './lib/video.js';
import {
  highlightsPage, listPage, loginPage, messagePage, readerPage, savePage, settingsPage, setupPage, updatePage,
} from './lib/views.js';

// The password and Claude key can be set in the app or in .env. The app's own settings win.
const ENV_PASSWORD = process.env.APP_PASSWORD || '';
if (ENV_PASSWORD && ENV_PASSWORD.length < 8) {
  console.error('APP_PASSWORD must be at least 8 characters.');
  process.exit(1);
}
const ENV_KEY = process.env.ANTHROPIC_API_KEY || '';
const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const MAX_BODY = 20 * 1024 * 1024;
// Shared with update.sh on the server, which does the actual updating.
const UPDATE_DIR = path.resolve(process.env.UPDATE_DIR || 'updates');
const { version: VERSION } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'readlater.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    byline TEXT NOT NULL DEFAULT '',
    site TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    words INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'unread',
    favourite INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'processing',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS highlights (
    id INTEGER PRIMARY KEY,
    item_id INTEGER NOT NULL,
    quote TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    pos INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tokens (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    used_at TEXT
  );
  UPDATE items SET state = 'error', error = 'Interrupted by a restart. Try again.' WHERE state = 'processing';
`);
// Added after the first release, so older databases need them too.
for (const [name, type] of [['note', "TEXT NOT NULL DEFAULT ''"], ['image', "TEXT NOT NULL DEFAULT ''"],
  ['thumb', 'INTEGER NOT NULL DEFAULT 0'], ['progress', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = ?").get(name)) {
    db.exec(`ALTER TABLE items ADD COLUMN ${name} ${type}`);
  }
}

const getItem = (id) => db.prepare('SELECT * FROM items WHERE id = ?').get(id);
// Column names come from this file only, never from a request.
const update = (id, fields) => db.prepare(
  `UPDATE items SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
).run(...Object.values(fields), id);

const parseTags = (value) => [...new Set(
  String(value ?? '').split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean),
)].join(',');

function normaliseUrl(value) {
  const url = new URL(String(value).trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https links can be saved.');
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid|igsh|igshid)$/.test(key)) url.searchParams.delete(key);
  }
  if (!/^#[!/]/.test(url.hash)) url.hash = '';
  return url.href;
}

const thumbFile = (id) => path.join(DATA_DIR, 'thumbs', `${Number(id)}.jpg`);

let thumbQueue = Promise.resolve();
function queueThumb(id) {
  thumbQueue = thumbQueue.then(async () => {
    const item = getItem(id);
    if (!item || item.thumb) return;
    // No picture named by the page: use the first one in the article.
    const source = item.image || item.content.match(/<img[^>]+src="([^"]+)"/)?.[1].replaceAll('&amp;', '&');
    if (source && await makeThumb(source, item.url, thumbFile(id))) update(id, { thumb: 1 });
  }).catch((err) => console.warn(`Thumbnail for item ${id}:`, err.message));
}

async function loadArticle(id, pageHtml) {
  const { url, text } = getItem(id);
  try {
    const page = pageHtml ? extract(pageHtml, url) : await fetchAndExtract(url);
    if (!page.text) throw new Error('No readable text was found. Try saving it with the browser extension.');
    update(id, { ...page, state: 'ready', error: '' });
  } catch (err) {
    // An earlier good copy stays good; otherwise the link itself is still saved.
    if (!text) update(id, { state: 'error', error: err.message });
    return err.message;
  }
}

// Gets the full text of a link that has none yet, such as an imported one. The imported title
// and excerpt stay, and they are still there if the page can't be read.
async function fillArticle(id) {
  const item = getItem(id);
  if (!item || item.content) return;
  const problem = await loadArticle(id);
  if (getItem(id)) {
    update(id, { title: item.title, ...(item.excerpt && { excerpt: item.excerpt }), ...(item.image && { image: item.image }) });
    queueThumb(id);
  }
  return problem;
}

// Summaries asked for from the list run one at a time in the background.
const summaries = new Map(); // id -> '' while waiting, or why it failed
let summaryQueue = Promise.resolve();
function queueSummary(id) {
  if (summaries.get(id) === '') return;
  summaries.set(id, '');
  summaryQueue = summaryQueue.then(async () => {
    try {
      await fillArticle(id); // imported links may not have their text yet
      const item = getItem(id);
      if (!item) return;
      if (!item.content) throw new Error('The article text could not be fetched.');
      update(id, { summary: await summarise(item.title, item.text) });
      summaries.delete(id);
    } catch (err) {
      summaries.set(id, err.message);
    }
  }).catch((err) => console.error(err));
}

// One video at a time: transcription is memory hungry.
let videoQueue = Promise.resolve();
function queueVideo(id) {
  update(id, { state: 'processing', error: '' });
  videoQueue = videoQueue.then(async () => {
    const item = getItem(id);
    if (!item) return;
    try {
      const r = await analyseVideo(item.url);
      update(id, {
        title: r.title,
        byline: r.uploader,
        excerpt: r.summary.slice(0, 280),
        summary: r.summary,
        details: JSON.stringify({
          key_points: r.key_points, links: r.links, caption: r.caption, transcript: r.transcript, note: r.note,
        }),
        text: [r.summary, ...r.key_points, r.caption, r.transcript, ...r.links.map((l) => `${l.label} ${l.url}`)].join('\n'),
        state: 'ready',
      });
      if (r.frame && getItem(id) && !getItem(id).thumb) {
        mkdirSync(path.dirname(thumbFile(id)), { recursive: true });
        writeFileSync(thumbFile(id), Buffer.from(r.frame, 'base64'));
        update(id, { thumb: 1 });
      }
    } catch (err) {
      console.error(`Video ${item.url}:`, err.message);
      update(id, { state: 'error', error: err.message });
    }
  }).catch((err) => console.error(err));
}

// Left to itself, SQLite gives a deleted newest item's id to the next one, and slow work still
// holding that id (video, fetch, summary) would write onto it. Counting here never reuses one.
let lastId = db.prepare('SELECT MAX(id) AS id FROM items').get().id ?? 0;

// Column names come from this file only, as in update().
function insert(fields) {
  const id = ++lastId;
  const columns = ['id', ...Object.keys(fields)];
  db.prepare(`INSERT INTO items (${columns}) VALUES (${columns.map(() => '?')})`).run(id, ...Object.values(fields));
  return id;
}
const siteOf = (link) => new URL(link).hostname.replace(/^www\./, '');

// Imported articles are fetched one at a time in the background. Nothing here calls Claude:
// videos wait for their Analyse button, so an import costs nothing.
let importQueue = Promise.resolve();
function importBookmarks(csv) {
  const counts = { added: 0, existing: 0, invalid: 0, videos: 0 };
  for (const row of parseExport(csv)) {
    let link;
    try {
      link = normaliseUrl(row.url);
    } catch {
      counts.invalid++;
      continue;
    }
    const existing = db.prepare('SELECT id, image FROM items WHERE url = ?').get(link);
    if (existing) {
      if (!existing.image && row.image) {
        update(existing.id, { image: row.image });
        queueThumb(existing.id);
      }
      counts.existing++;
      continue;
    }
    const video = isInstagram(link);
    const created = new Date(row.created);
    const id = insert({
      url: link,
      kind: video ? 'video' : 'article',
      title: row.title || link,
      site: siteOf(link),
      excerpt: row.excerpt,
      note: row.note,
      image: row.image,
      text: row.excerpt || row.title || link,
      tags: parseTags(row.tags),
      favourite: row.favourite ? 1 : 0,
      state: 'ready',
      created_at: (Number.isNaN(created.getTime()) ? new Date() : created).toISOString(),
    });
    counts.added++;
    if (row.image) queueThumb(id);
    if (video) counts.videos++;
    else importQueue = importQueue.then(() => fillArticle(id)).catch((err) => console.error(err));
  }
  return counts;
}

async function save({ url, html: pageHtml, title, tags, favourite }) {
  const link = normaliseUrl(url);
  const video = isInstagram(link);
  let item = db.prepare('SELECT * FROM items WHERE url = ?').get(link);
  if (item) {
    update(item.id, { status: 'unread', tags: parseTags(`${item.tags},${tags ?? ''}`), ...(favourite && { favourite: 1 }) });
    if (item.state === 'processing' || (item.state === 'ready' && (video || !pageHtml))) return item.id;
  } else {
    item = {
      id: insert({
        url: link,
        kind: video ? 'video' : 'article',
        title: String(title || link),
        site: siteOf(link),
        tags: parseTags(tags),
        favourite: favourite ? 1 : 0,
        created_at: new Date().toISOString(),
      }),
    };
  }
  if (video) queueVideo(item.id);
  else {
    await loadArticle(item.id, pageHtml);
    queueThumb(item.id);
  }
  return item.id;
}

function remove(id) {
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  db.prepare('DELETE FROM highlights WHERE item_id = ?').run(id);
  rmSync(thumbFile(id), { force: true });
  summaries.delete(id);
}

// The list's buttons: one item, or every ticked one.
function bulk(action, ids) {
  for (const id of ids) {
    const item = getItem(id);
    if (!item) continue;
    if (action === 'delete') remove(id);
    else if (action === 'archive') update(id, { status: 'archived' });
    else if (action === 'unarchive') update(id, { status: 'unread' });
    else if (action === 'favourite') update(id, { favourite: item.favourite ? 0 : 1 });
    else if (action === 'summarise') {
      // Anything already done is left alone, so it isn't billed twice.
      if (item.kind === 'video') {
        if (!item.details && item.state !== 'processing') queueVideo(id);
      } else if (!item.summary) queueSummary(id);
    }
  }
}

// Items saved before there were thumbnails get one now.
for (const { id } of db.prepare('SELECT id FROM items WHERE thumb = 0').all()) queueThumb(id);

const allTags = () => [...new Set(
  db.prepare("SELECT tags FROM items WHERE tags != ''").all().flatMap((row) => row.tags.split(',')),
)].sort();

const like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

// Either this server's own HTTPS, or a proxy in front that did it.
const isHttps = (req) => Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';

// The host is echoed into pages and the bookmarklet, so only a plain one is used.
function originOf(req) {
  const scheme = isHttps(req) ? 'https' : 'http';
  return `${scheme}://${/^[\w.:[\]-]+$/.test(req.headers.host) ? req.headers.host : 'localhost'}`;
}

const sidebar = (req, active, tag = '') => ({
  active, tag, certDays: certDaysLeft(), update: isNewer(release.tag) && release.tag, tags: allTags(), version: VERSION, host: new URL(originOf(req)).host,
  counts: db.prepare(`SELECT COALESCE(SUM(status = 'unread'), 0) AS unread, COALESCE(SUM(favourite), 0) AS favourites,
    COALESCE(SUM(status = 'archived'), 0) AS archived, (SELECT COUNT(*) FROM highlights) AS highlights FROM items`).get(),
});

const VIEWS = {
  unread: "status = 'unread'",
  progress: "status = 'unread' AND progress > 0 AND progress < 100",
  favourites: 'favourite = 1',
  archive: "status = 'archived'",
};
const SORTS = {
  new: 'created_at DESC, id DESC',
  old: 'created_at, id',
  short: 'words = 0, words, created_at DESC', // no text yet goes last
};

function list(req, params) {
  const view = params.get('view') || 'unread';
  const q = params.get('q') || '';
  const tag = params.get('tag') || '';
  const sort = Object.hasOwn(SORTS, params.get('sort') ?? '') ? params.get('sort') : 'new';
  const where = [];
  const args = [];
  if (Object.hasOwn(VIEWS, view)) where.push(VIEWS[view]);
  if (tag) {
    where.push("instr(',' || tags || ',', ?) > 0");
    args.push(`,${tag},`);
  }
  if (q) {
    // ponytail: LIKE scan, fine for thousands of items; move to FTS5 if search gets slow.
    where.push("((title || ' ' || url || ' ' || tags || ' ' || summary || ' ' || note || ' ' || text) LIKE ? ESCAPE '\\'"
      + " OR EXISTS (SELECT 1 FROM highlights h WHERE h.item_id = items.id AND (h.quote || ' ' || h.note) LIKE ? ESCAPE '\\'))");
    args.push(like(q), like(q));
  }
  const columns = 'id, url, kind, title, site, excerpt, words, summary, tags, status, favourite, state, error, created_at, progress, thumb';
  const items = db.prepare(
    `SELECT ${columns} FROM items ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORTS[sort]}`,
  ).all(...args);
  const active = tag || q ? '' : ['archive', 'favourites'].includes(view) ? view : 'unread';
  return listPage({ side: sidebar(req, active, tag), items, view, q, tag, sort, summaries, back: `/?${params}` });
}

function reader(item) {
  const highlights = db.prepare('SELECT * FROM highlights WHERE item_id = ? ORDER BY id').all(item.id);
  const next = db.prepare(`SELECT id FROM items WHERE status = 'unread' AND (created_at < ? OR (created_at = ? AND id < ?))
    ORDER BY created_at DESC, id DESC LIMIT 1`).get(item.created_at, item.created_at, item.id)?.id;
  return readerPage({ item, allTags: allTags(), highlights, next });
}

function highlightList(req, params) {
  const q = params.get('q') || '';
  const notesOnly = params.get('notes') === '1';
  const rows = db.prepare(`SELECT h.*, items.title, items.site FROM highlights h JOIN items ON items.id = h.item_id
    WHERE (h.quote || ' ' || h.note || ' ' || items.title) LIKE ? ESCAPE '\\' ${notesOnly ? "AND h.note != ''" : ''}
    ORDER BY items.created_at DESC, h.item_id, h.id`).all(like(q));
  const totals = db.prepare(`SELECT COUNT(*) AS highlights, COALESCE(SUM(note != ''), 0) AS notes,
    COUNT(DISTINCT item_id) AS articles FROM highlights`).get();
  return highlightsPage({ side: sidebar(req, 'highlights'), rows, q, notesOnly, totals });
}

function exportItems() {
  const highlights = Map.groupBy(
    db.prepare('SELECT item_id, quote, note, created_at FROM highlights ORDER BY id').all(), (h) => h.item_id,
  );
  return db.prepare('SELECT * FROM items ORDER BY created_at DESC, id DESC').all().map((item) => ({
    ...item, highlights: (highlights.get(item.id) ?? []).map(({ item_id, ...rest }) => rest),
  }));
}

const markdown = (items) => items.map((i) => [
  `## [${i.title.replace(/[[\]]/g, '\\$&')}](${i.url})`,
  i.tags && `Tags: ${i.tags}`,
  i.summary,
  i.note && `Note: ${i.note}`,
  ...i.highlights.map((h) => `> ${h.quote.replaceAll('\n', '\n> ')}${h.note && `\n\n${h.note}`}`),
].filter(Boolean).join('\n\n')).join('\n\n');

async function storageUsed() {
  const thumbs = await readdir(path.join(DATA_DIR, 'thumbs')).catch(() => []);
  const sizes = await Promise.all(['readlater.db', 'readlater.db-wal', ...thumbs.map((n) => `thumbs/${n}`)]
    .map((name) => stat(path.join(DATA_DIR, name)).then((s) => s.size, () => 0)));
  return `${(sizes.reduce((a, b) => a + b, 0) / 1024 / 1024).toFixed(1)} MB`;
}

const SAVED = {
  password: 'Password changed. Your other browsers have been signed out.',
  key: 'Claude API key saved.',
  'key-removed': 'Claude API key removed.',
};
const settings = async (req, result, token, error) => settingsPage({
  account: {
    error,
    notice: SAVED[new URL(req.url, 'http://localhost').searchParams.get('saved')],
    passwordFrom: setting('password') ? 'app' : 'env',
    keyFrom: setting('anthropic_key') ? 'app' : ENV_KEY ? 'env' : '',
    keyEnd: (setting('anthropic_key') || ENV_KEY).slice(-4),
  },
  side: sidebar(req, 'settings'), origin: originOf(req), result, token, backups: backupNames(), update: await updateState(),
  cert: CERT && { expires: CERT.expires.toISOString(), days: certDaysLeft() },
  tokens: db.prepare('SELECT id, name, created_at, used_at FROM tokens ORDER BY id DESC').all(), storage: await storageUsed(), version: VERSION,
});

// ---- New releases on GitHub ----
// The app only checks and offers. update.sh on the server does the installing, and only of a release tag
// from the repository named in its own .env, so the app never chooses what code runs.
const REPO_SETTING = process.env.GITHUB_REPO ?? 'LiamHammersley/Shelf'; // set it empty to stop checking
const REPO = /^[\w.-]+\/[\w.-]+$/.test(REPO_SETTING) ? REPO_SETTING : '';
const GITHUB_API = process.env.GITHUB_API || 'https://api.github.com';
let release = { tag: '', notes: '', checked: '', error: '' };
function isNewer(tag) {
  if (!tag) return false;
  const [a, b] = [tag.slice(1), VERSION].map((v) => v.split('.').map(Number));
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}
async function checkForRelease() {
  if (!REPO) return;
  const checked = new Date().toISOString();
  try {
    const res = await fetch(`${GITHUB_API}/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Shelf' }, signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) { // nothing published yet
      release = { tag: '', notes: '', checked, error: '' };
      return;
    }
    if (!res.ok) throw new Error(`GitHub returned ${res.status}.`);
    const { tag_name: tag, body } = await res.json();
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`The latest release is tagged "${tag}", not like v1.2.3, so it was ignored.`);
    release = { tag, notes: String(body ?? '').slice(0, 5000), checked, error: '' };
  } catch (err) {
    release = { ...release, checked, error: err.message };
  }
}
checkForRelease();
setInterval(checkForRelease, 6 * 60 * 60_000).unref();

async function updateState() {
  const file = (name) => path.join(UPDATE_DIR, name);
  const age = await stat(file('alive')).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  return {
    ready: age < 3 * 60_000,
    pending: ['install-request', 'working'].some((name) => existsSync(file(name))),
    message: await readFile(file('status.txt'), 'utf8').catch(() => ''),
    version: VERSION,
    repo: REPO,
    release,
    newer: isNewer(release.tag),
  };
}

// ---- Daily backups ----
// A copy of the database each day, kept in the data volume. The newest 7 are kept.
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const backupNames = () => (existsSync(BACKUP_DIR) ? readdirSync(BACKUP_DIR) : [])
  .filter((name) => /^shelf-\d{4}-\d\d-\d\d\.db$/.test(name)).sort();
function dailyBackup() {
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `shelf-${new Date().toISOString().slice(0, 10)}.db`);
    if (!existsSync(file)) {
      // Renamed into place, so a half-written copy never counts as that day's backup.
      rmSync(`${file}.tmp`, { force: true });
      db.prepare('VACUUM INTO ?').run(`${file}.tmp`);
      renameSync(`${file}.tmp`, file);
    }
    for (const old of backupNames().slice(0, -7)) rmSync(path.join(BACKUP_DIR, old));
  } catch (err) {
    console.error('Backup failed:', err.message);
  }
}
dailyBackup();
setInterval(dailyBackup, 60 * 60_000).unref();

// ---- HTTP ----
const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
const tokenHash = (key) => digest(key).toString('hex');

const setting = (name) => db.prepare('SELECT value FROM settings WHERE name = ?').get(name)?.value ?? '';
const store = (name, value) => (value
  ? db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, value)
  : db.prepare('DELETE FROM settings WHERE name = ?').run(name));

// A password set in the app is kept only as a scrypt hash.
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}
function checkPassword(password) {
  const stored = setting('password');
  if (!stored) return Boolean(ENV_PASSWORD) && same(password, ENV_PASSWORD);
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(String(password ?? ''), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}
const passwordProblem = (password = '', confirm = '') => (password.length < 8 ? 'Use at least 8 characters for the password.'
  : password.length > 200 ? 'Use at most 200 characters for the password.'
    : password !== confirm ? "The two passwords don't match." : '');
const validKey = (key) => /^sk-ant-[\w-]{20,300}$/.test(key);
const needsSetup = () => !setting('password') && !ENV_PASSWORD;
// Changing the password changes this, which signs out every other browser.
const session = () => crypto.createHmac('sha256', setting('password') || ENV_PASSWORD).update('read-later-session').digest('hex');
const signedIn = (req) => ({
  'Set-Cookie': `session=${session()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${isHttps(req) ? '; Secure' : ''}`,
});
// ponytail: the Anthropic SDK reads this variable, so a key saved in the app reaches it this way.
function applyKey() {
  const key = setting('anthropic_key') || ENV_KEY;
  if (key) process.env.ANTHROPIC_API_KEY = key;
  else delete process.env.ANTHROPIC_API_KEY;
}
applyKey();
// Setup needs this code from the server's log, so a stranger can't claim a new install before you do.
const SETUP_CODE = crypto.randomBytes(6).toString('hex');

const failures = new Map(); // ip -> { count, until }
const blocked = (ip) => failures.get(ip)?.count >= 10 && failures.get(ip).until > Date.now();
function fail(ip) {
  const f = failures.get(ip);
  const count = f && f.until > Date.now() ? f.count + 1 : 1;
  failures.set(ip, { count, until: Date.now() + 15 * 60_000 });
}

// The cookie's SameSite setting treats every site on the same domain as one site, so a form on
// another subdomain could still post here with it. Browsers say where a request came from.
function fromHere(req) {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin' || site === 'none';
  // Browsers too old to send that: Origin reads "null" under this app's no-referrer policy.
  const { origin } = req.headers;
  return !origin || origin === 'null' || origin === originOf(req);
}

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; img-src 'self' http: https: data:; media-src http: https:; "
    + "style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const send = (res, status, body, type = 'text/html; charset=utf-8', extra = {}) => {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
};
const json = (res, status, data) => send(res, status, JSON.stringify(data), 'application/json');
const redirect = (res, to, extra = {}) => send(res, 303, '', 'text/plain', { Location: to, ...extra });

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Too large.'), { status: 413 });
    chunks.push(chunk);
  }
  const type = req.headers['content-type'] || '';
  const raw = Buffer.concat(chunks);
  if (type.startsWith('multipart/form-data')) {
    return Object.fromEntries(await new Response(raw, { headers: { 'content-type': type } }).formData());
  }
  const body = raw.toString('utf8');
  if (type.startsWith('application/json')) return JSON.parse(body);
  return Object.fromEntries(new URLSearchParams(body));
}

const asset = (file) => new URL(file, import.meta.url);
// ponytail: Latin letters only; other alphabets fall back to the device's fonts.
const font = (file) => asset('./node_modules/@fontsource-variable/' + file);
const STATIC = {
  '/static/style.css': [asset('./public/style.css'), 'text/css'],
  '/static/app.js': [asset('./public/app.js'), 'text/javascript'],
  '/static/icon-192.png': [asset('./public/icon-192.png'), 'image/png'],
  '/static/icon-512.png': [asset('./public/icon-512.png'), 'image/png'],
  '/static/inter.woff2': [font('inter/files/inter-latin-wght-normal.woff2'), 'font/woff2'],
  '/static/serif.woff2': [font('source-serif-4/files/source-serif-4-latin-wght-normal.woff2'), 'font/woff2'],
  '/static/serif-italic.woff2': [font('source-serif-4/files/source-serif-4-latin-wght-italic.woff2'), 'font/woff2'],
  '/manifest.webmanifest': [asset('./public/manifest.webmanifest'), 'application/manifest+json'],
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;
  // Behind a proxy every visitor shares its address, so use the one it appends.
  // Only with TRUST_PROXY: otherwise anyone could send the header and dodge the lockout.
  const ip = (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').pop().trim())
    || req.socket.remoteAddress;

  if (Object.hasOwn(STATIC, pathname)) {
    const [file, type] = STATIC[pathname];
    return send(res, 200, await readFile(file), type, { 'Cache-Control': 'max-age=3600' });
  }
  if (pathname === '/health') return send(res, 200, 'ok', 'text/plain');

  // API for the browser extension and phone shortcuts. They use an access token, never the password,
  // and a token can only do what is under here.
  if (pathname.startsWith('/api/')) {
    if (blocked(ip)) return json(res, 429, { error: 'Too many failed attempts. Wait 15 minutes.' });
    const key = req.headers.authorization?.match(/^Bearer (shelf_[\w-]{43})$/)?.[1];
    const token = key && db.prepare('SELECT id FROM tokens WHERE hash = ?').get(tokenHash(key));
    if (!token) {
      fail(ip);
      return json(res, 401, { error: 'That access token is not valid. Create a new one in Settings.' });
    }
    db.prepare('UPDATE tokens SET used_at = ? WHERE id = ?').run(new Date().toISOString(), token.id);
    if (pathname === '/api/ping') return json(res, 200, { ok: true });
    if (pathname === '/api/save' && req.method === 'POST') {
      try {
        const id = await save(await readBody(req));
        const { title, state, error } = getItem(id);
        return json(res, 200, { id, title, state, error });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
    return json(res, 404, { error: 'Not found.' });
  }

  if (req.method === 'POST' && !fromHere(req)) {
    return send(res, 403, messagePage('Not allowed', 'That request came from another website, so it was ignored.'));
  }

  if (needsSetup()) {
    if (pathname !== '/setup') return redirect(res, '/setup');
    if (req.method !== 'POST') return send(res, 200, setupPage());
    if (blocked(ip)) return send(res, 429, messagePage('Slow down', 'Too many failed attempts. Wait 15 minutes.'));
    const form = await readBody(req);
    if (!same(String(form.code ?? '').trim().toLowerCase(), SETUP_CODE)) {
      fail(ip);
      return send(res, 401, setupPage("That setup code isn't right. Check the server's log for the current one."));
    }
    const key = String(form.key ?? '').trim();
    const problem = passwordProblem(form.password, form.confirm)
      || (key && !validKey(key) && "That doesn't look like a Claude API key. They start with sk-ant-.");
    if (problem) return send(res, 400, setupPage(problem));
    store('password', hashPassword(form.password));
    store('anthropic_key', key);
    applyKey();
    return redirect(res, '/', signedIn(req));
  }
  if (pathname === '/setup') return redirect(res, '/');

  // Printable ASCII only: browsers drop tabs from addresses, turning "/<tab>/host" into "//host".
  const next = (value) => (/^\/(?!\/)[!-\[\]-~]*$/.test(value || '') ? value : '/');
  if (pathname === '/login') {
    if (req.method !== 'POST') return send(res, 200, loginPage(false, next(url.searchParams.get('next'))));
    if (blocked(ip)) return send(res, 429, messagePage('Slow down', 'Too many failed attempts. Wait 15 minutes.'));
    const form = await readBody(req);
    if (!checkPassword(form.password)) {
      fail(ip);
      return send(res, 401, loginPage(true, next(form.next)));
    }
    return redirect(res, next(form.next), signedIn(req));
  }

  // SameSite=Lax keeps this cookie off cross-site POSTs, which covers CSRF.
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1];
  if (!cookie || !same(cookie, session())) return redirect(res, `/login?next=${encodeURIComponent(req.url)}`);

  if (req.method === 'GET') {
    if (pathname === '/') return send(res, 200, list(req, url.searchParams));
    if (pathname === '/highlights') return send(res, 200, highlightList(req, url.searchParams));
    if (pathname === '/settings') return send(res, 200, await settings(req));
    const download = (name, body, type) => send(res, 200, body, type, { 'Content-Disposition': 'attachment; filename="' + name + '"' });
    if (pathname === '/export.json') return download('shelf.json', JSON.stringify(exportItems(), null, 2), 'application/json');
    if (pathname === '/export.md') return download('shelf.md', markdown(exportItems()), 'text/markdown; charset=utf-8');
    if (pathname === '/highlights.md') {
      return download('shelf-highlights.md', markdown(exportItems().filter((i) => i.highlights.length)), 'text/markdown; charset=utf-8');
    }
    if (pathname === '/backup') {
      const copy = path.join(DATA_DIR, 'backup-' + crypto.randomUUID() + '.db');
      try {
        db.prepare('VACUUM INTO ?').run(copy);
        return download('shelf-backup.db', await readFile(copy), 'application/vnd.sqlite3');
      } finally {
        rmSync(copy, { force: true });
      }
    }
    const thumb = pathname.match(/^\/thumb\/(\d+)$/);
    if (thumb) {
      const picture = await readFile(thumbFile(thumb[1])).catch(() => null);
      if (!picture) return send(res, 404, 'No picture.', 'text/plain');
      return send(res, 200, picture, 'image/jpeg', { 'Cache-Control': 'private, max-age=86400' });
    }
    if (pathname === '/import') return redirect(res, '/settings#import');
    if (pathname === '/extension') return redirect(res, '/settings#saving');
    if (pathname === '/update') return send(res, 200, updatePage({ side: sidebar(req, 'settings'), ...await updateState() }));
    if (pathname === '/extension.zip') {
      // Zipped when the image is built, so it always matches the running version.
      const zip = await readFile(new URL('./extension.zip', import.meta.url)).catch(() => null);
      if (!zip) return send(res, 404, messagePage('Not found', 'The extension is only packaged in the container.'));
      return send(res, 200, zip, 'application/zip', {
        'Content-Disposition': 'attachment; filename="read-later-extension.zip"',
      });
    }
    if (pathname === '/save') {
      // Android's share sheet often puts the link in "text" rather than "url".
      const shared = ['url', 'text', 'title'].map((k) => url.searchParams.get(k) || '').join(' ');
      return send(res, 200, savePage(shared.match(/https?:\/\/\S+/)?.[0] || '', allTags()));
    }
  }
  if (req.method === 'POST' && pathname === '/add') {
    try {
      return redirect(res, `/items/${await save(await readBody(req))}`);
    } catch (err) {
      return send(res, 400, messagePage('Not saved', err.message));
    }
  }

  if (req.method === 'POST' && pathname === '/logout') {
    return redirect(res, '/login', { 'Set-Cookie': 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  const highlight = req.method === 'POST' && pathname.match(/^\/highlights\/(\d+)\/(note|delete)$/);
  if (highlight) {
    const [, id, verb] = highlight;
    const { note } = await readBody(req);
    if (verb === 'delete') db.prepare('DELETE FROM highlights WHERE id = ?').run(Number(id));
    else db.prepare('UPDATE highlights SET note = ? WHERE id = ?').run(String(note ?? '').trim().slice(0, 5000), Number(id));
    return redirect(res, '/highlights');
  }

  if (req.method === 'POST' && pathname === '/password') {
    if (blocked(ip)) return send(res, 429, messagePage('Slow down', 'Too many failed attempts. Wait 15 minutes.'));
    const form = await readBody(req);
    if (!checkPassword(form.current)) {
      fail(ip);
      return send(res, 400, await settings(req, undefined, undefined, 'Your current password was wrong, so nothing changed.'));
    }
    const problem = passwordProblem(form.password, form.confirm);
    if (problem) return send(res, 400, await settings(req, undefined, undefined, problem));
    store('password', hashPassword(form.password));
    return redirect(res, '/settings?saved=password#account', signedIn(req));
  }
  if (req.method === 'POST' && pathname === '/apikey') {
    const form = await readBody(req);
    const key = form.remove ? '' : String(form.key ?? '').trim();
    if (!form.remove && !validKey(key)) {
      return send(res, 400, await settings(req, undefined, undefined, "That doesn't look like a Claude API key. They start with sk-ant-."));
    }
    store('anthropic_key', key);
    applyKey();
    return redirect(res, `/settings?saved=${key ? 'key' : 'key-removed'}#account`);
  }
  if (req.method === 'POST' && pathname === '/tokens') {
    const name = String((await readBody(req)).name ?? '').trim().slice(0, 60) || 'Unnamed';
    // Shown on this one page only: just its hash is kept.
    const key = `shelf_${crypto.randomBytes(32).toString('base64url')}`;
    db.prepare('INSERT INTO tokens (name, hash, created_at) VALUES (?, ?, ?)').run(name, tokenHash(key), new Date().toISOString());
    return send(res, 200, await settings(req, undefined, key));
  }
  const revoke = req.method === 'POST' && pathname.match(/^\/tokens\/(\d+)\/delete$/);
  if (revoke) {
    db.prepare('DELETE FROM tokens WHERE id = ?').run(Number(revoke[1]));
    return redirect(res, '/settings#tokens');
  }

  if (req.method === 'POST' && pathname === '/bulk') {
    const form = await readBody(req);
    const [action, one] = String(form.do ?? '').split(':');
    const ids = one ? [Number(one)]
      : Object.keys(form).filter((k) => /^sel-\d+$/.test(k)).map((k) => Number(k.slice(4)));
    bulk(action, ids);
    return redirect(res, next(form.back));
  }
  if (req.method === 'POST' && pathname === '/import') {
    try {
      const { file } = await readBody(req);
      if (typeof file?.text !== 'function') throw new Error('Choose a CSV file to import.');
      return send(res, 200, await settings(req, importBookmarks(await file.text())));
    } catch (err) {
      return send(res, err.status || 400, messagePage('Not imported', err.message, '/settings#import'));
    }
  }

  if (req.method === 'POST' && pathname === '/update/check') {
    const { back } = await readBody(req);
    await checkForRelease();
    return redirect(res, next(back));
  }
  // Signing in is enough: all this can do is install the latest release from your own repository.
  if (req.method === 'POST' && pathname === '/update') {
    const refuse = (status, why) => send(res, status, messagePage('Not updated', why, '/update'));
    const state = await updateState();
    if (!state.newer) return refuse(409, 'There is no newer release to install.');
    if (!state.ready) return refuse(409, 'The updater is not running on the server.');
    if (state.pending) return refuse(409, 'An update is already in progress.');
    await writeFile(path.join(UPDATE_DIR, 'status.txt'), `Installing ${release.tag}. Waiting for the updater, up to a minute.`);
    // Renamed into place so the updater never reads half a file.
    await writeFile(path.join(UPDATE_DIR, 'request.tmp'), `${release.tag}\n`);
    await rename(path.join(UPDATE_DIR, 'request.tmp'), path.join(UPDATE_DIR, 'install-request'));
    return redirect(res, '/update');
  }

  const [, id, verb] = pathname.match(/^\/items\/(\d+)(?:\/(\w+))?$/) || [];
  const item = id && getItem(Number(id));
  if (!item) return send(res, 404, messagePage('Not found', 'There is nothing at this address.'));
  if (req.method === 'GET' && !verb) return send(res, 200, reader(item));
  if (req.method !== 'POST') return send(res, 405, messagePage('Not allowed', 'Use the buttons on the item.'));

  const form = await readBody(req);
  const back = `/items/${item.id}`;
  switch (verb) {
    case 'summarise':
      try {
        update(item.id, { summary: await summarise(item.title, item.text) });
      } catch (err) {
        return send(res, 502, messagePage('Could not summarise', err.message, back));
      }
      break;
    case 'favourite': update(item.id, { favourite: item.favourite ? 0 : 1 }); break;
    case 'archive':
      update(item.id, { status: item.status === 'archived' ? 'unread' : 'archived' });
      return redirect(res, form.stay ? back : '/');
    // These two are sent by the reader's own script, not by a form.
    case 'progress': {
      const progress = Math.min(100, Math.max(0, Math.round(Number(form.progress) || 0)));
      update(item.id, { progress, ...(form.archive && progress === 100 && { status: 'archived' }) });
      return send(res, 204, '', 'text/plain');
    }
    case 'highlight': {
      const quote = String(form.quote ?? '').trim();
      const note = String(form.note ?? '').trim();
      if (!quote || quote.length > 5000 || note.length > 5000) return send(res, 400, 'Not a highlight.', 'text/plain');
      db.prepare('INSERT INTO highlights (item_id, quote, note, pos, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(item.id, quote, note, Math.max(0, Math.trunc(Number(form.pos) || 0)), new Date().toISOString());
      return send(res, 204, '', 'text/plain');
    }
    // "add" is set when one of the suggested tags was clicked.
    case 'tags': update(item.id, { tags: parseTags(`${form.tags ?? ''},${form.add ?? ''}`) }); break;
    case 'retry':
      if (item.state === 'processing') break;
      if (item.kind === 'video') queueVideo(item.id);
      // Never re-fetch a good article: it could overwrite a copy clipped from behind a login.
      else if (item.state === 'error') {
        await loadArticle(item.id);
        queueThumb(item.id);
      } else {
        const problem = await fillArticle(item.id); // does nothing if there is already a copy
        if (problem) return send(res, 502, messagePage('Could not fetch the article', problem, back));
      }
      break;
    case 'delete':
      remove(item.id);
      return redirect(res, '/');
    default: return send(res, 404, messagePage('Not found', 'Unknown action.'));
  }
  return redirect(res, back);
}

// Read at start-up, so restart after renewing the certificate.
const certFile = (name) => path.join(DATA_DIR, 'certs', name);
const CERT = existsSync(certFile('key.pem')) && (() => {
  const cert = readFileSync(certFile('fullchain.pem'));
  return { cert, key: readFileSync(certFile('key.pem')), expires: new Date(new crypto.X509Certificate(cert).validTo) };
})();
function certDaysLeft() {
  return CERT ? Math.floor((CERT.expires - Date.now()) / 86_400_000) : null;
}

const onRequest = (req, res) => {
  if (CERT) {
    // Only for this exact name: other sites on the domain are left to choose for themselves.
    if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    // Plain HTTP only answers health checks and sends everyone else on to HTTPS,
    // so a password or cookie never crosses the network unencrypted.
    else if (!req.url.startsWith('/health')) {
      const host = /^[\w.-]+$/.test(req.headers.host?.replace(/:\d+$/, '') ?? '') ? req.headers.host.replace(/:\d+$/, '') : '';
      if (!host) return send(res, 400, 'Use the https:// address.', 'text/plain');
      return send(res, 301, '', 'text/plain', { Location: `https://${host}${req.url.startsWith('/') ? req.url : '/'}` });
    }
  }
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, err.status || 500, messagePage('Something went wrong', 'Check the server logs.'));
  });
};
const server = http.createServer(onRequest);
server.listen(PORT, () => {
  console.log(`Shelf is listening on port ${server.address().port}`);
  if (needsSetup()) console.log(`Open Shelf in a browser to set it up. Setup code: ${SETUP_CODE}`);
});
// HTTPS as well, once a certificate is in the data folder.
if (CERT) {
  const secureServer = https.createServer({ cert: CERT.cert, key: CERT.key }, onRequest);
  secureServer.listen(Number(process.env.HTTPS_PORT ?? 8443), () => console.log(`HTTPS is on (${secureServer.address().port})`));
  console.log(`The HTTPS certificate expires in ${certDaysLeft()} days.`);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
