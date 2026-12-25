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
import { grade, PASSAGES } from './lib/reading.js';
import { reveal, seal } from './lib/secret.js';
import { makeThumb } from './lib/thumbs.js';
import { analyseVideo, isInstagram } from './lib/video.js';
import {
  adminPage, highlightsPage, joinPage, resetPage, listPage, loginPage, messagePage, readerPage, readingTestPage, savePage, settingsPage, setupPage, updatePage,
} from './lib/views.js';

// Only used to create the first account, named "admin", when there are none. Accounts are set up in the app.
const ENV_PASSWORD = process.env.APP_PASSWORD || '';
if (ENV_PASSWORD && ENV_PASSWORD.length < 8) {
  console.error('APP_PASSWORD must be at least 8 characters.');
  process.exit(1);
}
// If set, the first account can only be made by someone who knows it.
const SETUP_CODE = process.env.SETUP_CODE || '';
if (SETUP_CODE && SETUP_CODE.length < 8) {
  console.error('SETUP_CODE must be at least 8 characters.');
  process.exit(1);
}
// The admin's Claude key until they save one in the app. Everyone else adds their own.
const ENV_KEY = process.env.ANTHROPIC_API_KEY || '';
const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const MAX_BODY = 20 * 1024 * 1024;
// Shared with update.sh on the server, which does the actual updating.
const UPDATE_DIR = path.resolve(process.env.UPDATE_DIR || 'updates');
const { version: VERSION } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'readlater.db'));
const ITEMS_TABLE = `CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL DEFAULT 1,
    url TEXT NOT NULL,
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
    created_at TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    thumb INTEGER NOT NULL DEFAULT 0,
    progress INTEGER NOT NULL DEFAULT 0,
    UNIQUE (user_id, url)
  );`;
db.exec(`
  PRAGMA journal_mode = WAL;
  ${ITEMS_TABLE}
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
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0,
    api_key TEXT NOT NULL DEFAULT '',
    shared_key INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL DEFAULT 1,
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
if (!db.prepare("SELECT 1 FROM pragma_table_info('tokens') WHERE name = 'user_id'").get()) {
  db.exec('ALTER TABLE tokens ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1');
}
for (const [table, name, type] of [['users', 'shared_key', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'seen_at', 'TEXT'],
  ['users', 'wpm', 'INTEGER NOT NULL DEFAULT 230'],
  ['invites', 'share_key', 'INTEGER NOT NULL DEFAULT 0'], ['invites', 'user_id', 'INTEGER']]) {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}
// Before 1.8 there was one reading list, with each link saved once. Now each person has their own, so the
// table is rebuilt to allow a link once per person. Everything saved so far goes to the first account.
if (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'items'").get().sql.includes('url TEXT NOT NULL UNIQUE')) {
  const columns = db.prepare("SELECT name FROM pragma_table_info('items')").all().map((c) => c.name).join(', ');
  db.exec('BEGIN');
  try {
    db.exec(`ALTER TABLE items RENAME TO items_old; ${ITEMS_TABLE}
      INSERT INTO items (${columns}) SELECT ${columns} FROM items_old; DROP TABLE items_old;`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const getItem = (id) => db.prepare('SELECT * FROM items WHERE id = ?').get(id);
// An item, only if it belongs to this person.
const owned = (id, user) => {
  const item = getItem(id);
  return item?.user_id === user.id ? item : undefined;
};
const getUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
// Everyone uses their own Claude key. The admin can also use the one in .env.
// Someone's own key wins. Otherwise the admin's, if they're the admin or the admin shares it with them.
const adminKey = () => {
  const admin = db.prepare('SELECT api_key FROM users WHERE admin = 1 ORDER BY id LIMIT 1').get();
  return admin ? reveal(admin.api_key) || ENV_KEY : '';
};
const ownerId = () => db.prepare('SELECT id FROM users WHERE admin = 1 ORDER BY id LIMIT 1').get()?.id;
const keyFor = (user) => reveal(user?.api_key) || (user && (user.id === ownerId() || user.shared_key) ? adminKey() : '');
const keyOf = (item) => keyFor(getUser(item.user_id));
// Only the admin's saves may reach the server's own network or use its Instagram cookies.
const isAdmin = (userId) => Boolean(getUser(userId)?.admin);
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
    if (source && await makeThumb(source, item.url, thumbFile(id), isAdmin(item.user_id))) update(id, { thumb: 1 });
  }).catch((err) => console.warn(`Thumbnail for item ${id}:`, err.message));
}

async function loadArticle(id, pageHtml) {
  const { url, text, user_id: userId } = getItem(id);
  try {
    const page = pageHtml ? extract(pageHtml, url) : await fetchAndExtract(url, isAdmin(userId));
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
      update(id, { summary: await summarise(item.title, item.text, keyOf(item)) });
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
      const r = await analyseVideo(item.url, keyOf(item), isAdmin(item.user_id));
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
function importBookmarks(user, csv) {
  const counts = { added: 0, existing: 0, invalid: 0, videos: 0 };
  for (const row of parseExport(csv)) {
    let link;
    try {
      link = normaliseUrl(row.url);
    } catch {
      counts.invalid++;
      continue;
    }
    const existing = db.prepare('SELECT id, image FROM items WHERE user_id = ? AND url = ?').get(user.id, link);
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
      user_id: user.id,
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

// Returns [id, saved before]. Saving again keeps the item and adds any new tags.
async function save(user, { url, html: pageHtml, title, tags, favourite }) {
  const link = normaliseUrl(url);
  const video = isInstagram(link);
  let item = db.prepare('SELECT * FROM items WHERE user_id = ? AND url = ?').get(user.id, link);
  const before = Boolean(item);
  if (item) {
    update(item.id, { status: 'unread', tags: parseTags(`${item.tags},${tags ?? ''}`), ...(favourite && { favourite: 1 }) });
    if (item.state === 'processing' || (item.state === 'ready' && (video || !pageHtml))) return [item.id, before];
  } else {
    item = {
      id: insert({
        user_id: user.id,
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
  return [item.id, before];
}

function remove(id) {
  db.prepare('DELETE FROM items WHERE id = ?').run(id);
  db.prepare('DELETE FROM highlights WHERE item_id = ?').run(id);
  rmSync(thumbFile(id), { force: true });
  summaries.delete(id);
}

function removeUser(id) {
  for (const item of db.prepare('SELECT id FROM items WHERE user_id = ?').all(id)) remove(item.id);
  for (const table of ['tokens', 'sessions', 'invites']) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

// The list's buttons: one item, or every ticked one.
function bulk(user, action, ids) {
  for (const id of ids) {
    const item = owned(id, user);
    if (!item) continue;
    if (action === 'delete') remove(id);
    else if (action === 'archive') update(id, { status: 'archived' });
    else if (action === 'unarchive') update(id, { status: 'unread', progress: 0 }); // Mark as unread: back in the list, from the start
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

const allTags = (userId) => [...new Set(
  db.prepare("SELECT tags FROM items WHERE user_id = ? AND tags != ''").all(userId).flatMap((row) => row.tags.split(',')),
)].sort();

const like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

// Either this server's own HTTPS, or a proxy in front that did it.
const isHttps = (req) => Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';

// The host is echoed into pages and the bookmarklet, so only a plain one is used.
function originOf(req) {
  const scheme = isHttps(req) ? 'https' : 'http';
  return `${scheme}://${/^[\w.:[\]-]+$/.test(req.headers.host) ? req.headers.host : 'localhost'}`;
}

// Server warnings are for the admin only.
const sidebar = (req, active, tag = '') => ({
  active, tag, tags: allTags(req.user.id), wpm: req.user.wpm, version: VERSION, host: new URL(originOf(req)).host,
  admin: Boolean(req.user.admin), certDays: req.user.admin ? certDaysLeft() : null, update: Boolean(req.user.admin) && isNewer(release.tag) && release.tag,
  counts: db.prepare(`SELECT COALESCE(SUM(status = 'unread'), 0) AS unread, COALESCE(SUM(favourite), 0) AS favourites,
    COALESCE(SUM(status = 'archived'), 0) AS archived, (SELECT COUNT(*) FROM highlights h JOIN items i ON i.id = h.item_id
    WHERE i.user_id = ?1) AS highlights FROM items WHERE user_id = ?1`).get(req.user.id),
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
  const where = ['user_id = ?'];
  const args = [req.user.id];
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
    `SELECT ${columns} FROM items WHERE ${where.join(' AND ')} ORDER BY ${SORTS[sort]}`,
  ).all(...args);
  const active = tag || q ? '' : ['archive', 'favourites'].includes(view) ? view : 'unread';
  return listPage({ side: sidebar(req, active, tag), items, view, q, tag, sort, summaries, back: `/?${params}` });
}

function reader(item, wpm) {
  const highlights = db.prepare('SELECT * FROM highlights WHERE item_id = ? ORDER BY id').all(item.id);
  const next = db.prepare(`SELECT id FROM items WHERE user_id = ? AND status = 'unread' AND (created_at < ? OR (created_at = ? AND id < ?))
    ORDER BY created_at DESC, id DESC LIMIT 1`).get(item.user_id, item.created_at, item.created_at, item.id)?.id;
  return readerPage({ item, allTags: allTags(item.user_id), highlights, next, wpm });
}

function highlightList(req, params) {
  const q = params.get('q') || '';
  const notesOnly = params.get('notes') === '1';
  const rows = db.prepare(`SELECT h.*, items.title, items.site FROM highlights h JOIN items ON items.id = h.item_id
    WHERE items.user_id = ? AND (h.quote || ' ' || h.note || ' ' || items.title) LIKE ? ESCAPE '\\' ${notesOnly ? "AND h.note != ''" : ''}
    ORDER BY items.created_at DESC, h.item_id, h.id`).all(req.user.id, like(q));
  const totals = db.prepare(`SELECT COUNT(*) AS highlights, COALESCE(SUM(h.note != ''), 0) AS notes,
    COUNT(DISTINCT h.item_id) AS articles FROM highlights h JOIN items i ON i.id = h.item_id WHERE i.user_id = ?`).get(req.user.id);
  return highlightsPage({ side: sidebar(req, 'highlights'), rows, q, notesOnly, totals });
}

function exportItems(userId) {
  const highlights = Map.groupBy(db.prepare(`SELECT h.item_id, h.quote, h.note, h.created_at FROM highlights h
    JOIN items i ON i.id = h.item_id WHERE i.user_id = ? ORDER BY h.id`).all(userId), (h) => h.item_id);
  return db.prepare('SELECT * FROM items WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(userId).map(({ user_id, ...item }) => ({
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
// extra: an import's result, a new token or invite link (shown once), or why a form was refused.
const settings = async (req, { result, token, error } = {}) => {
  const { user } = req;
  return settingsPage({
    account: {
      error,
      name: user.name, admin: Boolean(user.admin), wpm: user.wpm,
      notice: SAVED[new URL(req.url, 'http://localhost').searchParams.get('saved')],
      keyFrom: user.api_key ? 'app' : !keyFor(user) ? '' : user.id === ownerId() ? 'env' : 'shared',
      // A shared key stays hidden from the people it's shared with, even its last characters.
      keyEnd: user.api_key || user.id === ownerId() ? keyFor(user).slice(-4) : '',
    },
    side: sidebar(req, 'settings'), origin: originOf(req), result, token, version: VERSION,
    tokens: db.prepare('SELECT id, name, created_at, used_at FROM tokens WHERE user_id = ? ORDER BY id DESC').all(user.id),
  });
};
// The server and everyone's accounts, for the admin only.
const admin = async (req, { invite, reset } = {}) => adminPage({
  side: sidebar(req, 'admin'), origin: originOf(req), version: VERSION, me: req.user.id, owner: ownerId(), invite, reset, hasKey: Boolean(adminKey()),
  backups: backupNames(), update: await updateState(), storage: await storageUsed(),
  cert: CERT && { expires: CERT.expires.toISOString(), days: certDaysLeft() },
  users: db.prepare(`SELECT id, name, admin, shared_key, api_key != '' AS own_key, created_at, seen_at,
    (SELECT COUNT(*) FROM items WHERE user_id = users.id) AS items
    FROM users ORDER BY id`).all(),
  invites: db.prepare('SELECT id, created_at, expires_at, share_key FROM invites WHERE user_id IS NULL AND expires_at > ? ORDER BY id')
    .all(new Date().toISOString()),
});

// ---- New releases on GitHub ----
// The app only checks and offers. update.sh on the server does the installing, and only of a release tag
// from the repository named in its own .env, so the app never chooses what code runs.
const REPO_SETTING = process.env.GITHUB_REPO ?? 'Hach0011/Shelf'; // set it empty to stop checking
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
    // The end of what update.sh is doing, so the page can show it as it happens.
    log: (await readFile(file('build.log'), 'utf8').catch(() => '')).trimEnd().split('\n').slice(-40).join('\n'),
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
const tokenHash = (key) => digest(key).toString('hex');

const setting = (name) => db.prepare('SELECT value FROM settings WHERE name = ?').get(name)?.value ?? '';
const store = (name, value) => (value
  ? db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, value)
  : db.prepare('DELETE FROM settings WHERE name = ?').run(name));

// ---- Accounts ----
// Passwords are kept only as scrypt hashes.
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}
// Checked against a made-up hash when there is no such user, so a wrong username takes as long as a wrong password.
const NOBODY = hashPassword(crypto.randomUUID());
function passwordMatches(stored, password) {
  const [salt, hash] = (stored || NOBODY).split(':');
  const match = crypto.timingSafeEqual(crypto.scryptSync(String(password ?? ''), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
  return match && Boolean(stored);
}
const passwordProblem = (password = '', confirm = '') => (password.length < 8 ? 'Use at least 8 characters for the password.'
  : password.length > 200 ? 'Use at most 200 characters for the password.'
    : password !== confirm ? "The two passwords don't match." : '');
const validKey = (key) => /^sk-ant-[\w-]{20,300}$/.test(key);
const KEY_PROBLEM = "That doesn't look like a Claude API key. They start with sk-ant-.";
const findUser = (name) => db.prepare('SELECT * FROM users WHERE name = ?').get(String(name ?? '').trim());
// What's wrong with a new account's form, if anything.
function accountProblem({ name, password, confirm, key }) {
  if (!/^[\w.-]{2,40}$/.test(String(name ?? '').trim())) return 'Use 2 to 40 letters, numbers, dots, dashes or underscores for the username.';
  if (findUser(name)) return 'That username is taken.';
  const k = String(key ?? '').trim();
  return passwordProblem(String(password ?? ''), String(confirm ?? '')) || (k && !validKey(k) && KEY_PROBLEM) || '';
}
const createUser = ({ name, password, key, admin }) => Number(db.prepare(
  'INSERT INTO users (name, password, admin, api_key, created_at) VALUES (?, ?, ?, ?, ?)',
).run(String(name).trim(), password, admin ? 1 : 0, seal(String(key ?? '').trim()), new Date().toISOString()).lastInsertRowid);
// Only these fields of a sign-up form are used, so nobody can post their way to admin.
const newAccount = (form, admin) => createUser({ name: form.name, key: form.key, password: hashPassword(String(form.password)), admin });

// Before 1.8 there was one password. It becomes the "admin" account, which keeps everything saved so far.
if (!db.prepare('SELECT 1 FROM users').get() && (setting('password') || ENV_PASSWORD)) {
  createUser({ name: 'admin', password: setting('password') || hashPassword(ENV_PASSWORD), key: setting('anthropic_key'), admin: 1 });
  store('password', '');
  store('anthropic_key', '');
}
// Keys saved before 1.14 are plain text. Seal them, then vacuum so the old copies don't linger in the file.
const plain = db.prepare("SELECT id, api_key FROM users WHERE api_key != '' AND api_key NOT LIKE 'enc:%'").all();
for (const u of plain) db.prepare('UPDATE users SET api_key = ? WHERE id = ?').run(seal(u.api_key), u.id);
if (plain.length) db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE)');
const needsSetup = () => !db.prepare('SELECT 1 FROM users').get();

// Each browser gets its own random session. Only its hash is stored, so the database can't be used to sign in.
function startSession(req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (hash, user_id, created_at) VALUES (?, ?, ?)').run(tokenHash(token), userId, new Date().toISOString());
  return { 'Set-Cookie': `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${isHttps(req) ? '; Secure' : ''}` };
}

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
    const token = key && db.prepare('SELECT id, user_id FROM tokens WHERE hash = ?').get(tokenHash(key));
    const user = token && getUser(token.user_id);
    if (!user) {
      fail(ip);
      return json(res, 401, { error: 'That access token is not valid. Create a new one in Settings.' });
    }
    db.prepare('UPDATE tokens SET used_at = ? WHERE id = ?').run(new Date().toISOString(), token.id);
    if (pathname === '/api/ping') return json(res, 200, { ok: true });
    if (pathname === '/api/save' && req.method === 'POST') {
      try {
        const [id, before] = await save(user, await readBody(req));
        // Only what the popup shows about the page just saved: a token still can't list anything.
        const { title, site, words, tags, favourite, progress, created_at, state, error } = getItem(id);
        return json(res, 200, { id, before, title, site, words, tags, favourite, progress, created_at, state, error });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
    return json(res, 404, { error: 'Not found.' });
  }

  if (req.method === 'POST' && !fromHere(req)) {
    return send(res, 403, messagePage('Not allowed', 'That request came from another website, so it was ignored.'));
  }

  const slowDown = () => send(res, 429, messagePage('Slow down', 'Too many failed attempts. Wait 15 minutes.'));
  // The first account is the admin, made here by whoever opens Shelf first.
  if (needsSetup()) {
    if (pathname !== '/setup') return redirect(res, '/setup');
    if (req.method !== 'POST') return send(res, 200, setupPage('', Boolean(SETUP_CODE)));
    if (blocked(ip)) return slowDown();
    const form = await readBody(req);
    const sha = (s) => crypto.createHash('sha256').update(String(s ?? '')).digest();
    if (SETUP_CODE && !crypto.timingSafeEqual(sha(form.code), sha(SETUP_CODE))) {
      fail(ip);
      return send(res, 400, setupPage('That setup code is wrong.', true));
    }
    const problem = accountProblem(form);
    if (problem) return send(res, 400, setupPage(problem, Boolean(SETUP_CODE)));
    return redirect(res, '/', startSession(req, newAccount(form, true)));
  }
  if (pathname === '/setup') return redirect(res, '/');

  // Everyone else joins with a one-time invite link from the admin.
  const join = pathname.match(/^\/join\/([\w-]{43})$/);
  if (join) {
    if (blocked(ip)) return slowDown();
    const hash = tokenHash(join[1]);
    const found = db.prepare('SELECT share_key, user_id FROM invites WHERE hash = ? AND expires_at > ?').get(hash, new Date().toISOString());
    if (!found) {
      fail(ip);
      return send(res, 404, messagePage('This link has run out',
        'It has been used, cancelled or is too old. Ask the admin for a new one.', '/login'));
    }
    if (found.user_id) {
      const who = getUser(found.user_id);
      if (req.method !== 'POST') return send(res, 200, resetPage(who.name));
      const form = await readBody(req);
      const problem = passwordProblem(String(form.password ?? ''), String(form.confirm ?? ''));
      if (problem) return send(res, 400, resetPage(who.name, problem));
      if (!db.prepare('DELETE FROM invites WHERE hash = ?').run(hash).changes) return redirect(res, req.url);
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(form.password), who.id);
      // Signs them out everywhere, and any other reset link for them stops working.
      for (const table of ['sessions', 'invites']) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(who.id);
      return redirect(res, '/', startSession(req, who.id));
    }
    if (req.method !== 'POST') return send(res, 200, joinPage());
    const form = await readBody(req);
    const problem = accountProblem(form);
    if (problem) return send(res, 400, joinPage(problem));
    // Deleted first, so two people can't both use the same link.
    if (!db.prepare('DELETE FROM invites WHERE hash = ?').run(hash).changes) return redirect(res, req.url);
    const id = newAccount(form, false);
    // Ticked when the invite was made: they use the admin's key without ever seeing it.
    if (found.share_key) db.prepare('UPDATE users SET shared_key = 1 WHERE id = ?').run(id);
    return redirect(res, '/', startSession(req, id));
  }

  // Printable ASCII only: browsers drop tabs from addresses, turning "/<tab>/host" into "//host".
  const next = (value) => (/^\/(?!\/)[!-\[\]-~]*$/.test(value || '') ? value : '/');
  if (pathname === '/login') {
    if (req.method !== 'POST') return send(res, 200, loginPage(false, next(url.searchParams.get('next'))));
    if (blocked(ip)) return slowDown();
    const form = await readBody(req);
    const user = findUser(form.name);
    if (!passwordMatches(user?.password, form.password)) {
      fail(ip);
      return send(res, 401, loginPage(true, next(form.next), String(form.name ?? '')));
    }
    return redirect(res, next(form.next), startSession(req, user.id));
  }

  // SameSite=Lax keeps this cookie off cross-site POSTs, which covers CSRF.
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/)?.[1];
  req.user = cookie && db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.hash = ?')
    .get(tokenHash(cookie));
  if (!req.user) return redirect(res, `/login?next=${encodeURIComponent(req.url)}`);
  const { user } = req;
  // "Last active" on the Admin page. Written at most every 5 minutes, not on every request.
  const now = new Date();
  if (!user.seen_at || now - new Date(user.seen_at) > 5 * 60_000) {
    db.prepare('UPDATE users SET seen_at = ? WHERE id = ?').run(now.toISOString(), user.id);
  }
  // The server, its updates, the whole database and everyone's accounts.
  if (/^\/(update(\/\w+)?|admin|backup|invites(\/.*)?|users(\/.*)?)$/.test(pathname) && !user.admin) {
    return send(res, 403, messagePage('Not allowed', 'Only the admin can do that.'));
  }

  if (req.method === 'GET') {
    if (pathname === '/') return send(res, 200, list(req, url.searchParams));
    if (pathname === '/highlights') return send(res, 200, highlightList(req, url.searchParams));
    if (pathname === '/settings') return send(res, 200, await settings(req));
    if (pathname === '/reading-test') {
      const passage = Math.floor(Math.random() * PASSAGES.length);
      return send(res, 200, readingTestPage({ side: sidebar(req, 'settings'), passage }));
    }
    if (pathname === '/admin') return send(res, 200, await admin(req));
    const download = (name, body, type) => send(res, 200, body, type, { 'Content-Disposition': 'attachment; filename="' + name + '"' });
    if (pathname === '/export.json') return download('shelf.json', JSON.stringify(exportItems(user.id), null, 2), 'application/json');
    if (pathname === '/export.md') return download('shelf.md', markdown(exportItems(user.id)), 'text/markdown; charset=utf-8');
    if (pathname === '/highlights.md') {
      return download('shelf-highlights.md', markdown(exportItems(user.id).filter((i) => i.highlights.length)), 'text/markdown; charset=utf-8');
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
      const picture = owned(Number(thumb[1]), user) && await readFile(thumbFile(thumb[1])).catch(() => null);
      if (!picture) return send(res, 404, 'No picture.', 'text/plain');
      return send(res, 200, picture, 'image/jpeg', { 'Cache-Control': 'private, max-age=86400' });
    }
    if (pathname === '/import') return redirect(res, '/settings#import');
    if (pathname === '/extension') return redirect(res, '/settings#saving');
    if (pathname === '/update') return send(res, 200, updatePage({ side: sidebar(req, 'admin'), ...await updateState() }));
    // Polled by the update page while an update runs.
    if (pathname === '/update/progress') {
      const { pending, message, log } = await updateState();
      return json(res, 200, { pending, message, log, version: VERSION });
    }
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
      return send(res, 200, savePage(shared.match(/https?:\/\/\S+/)?.[0] || '', allTags(user.id)));
    }
  }
  if (req.method === 'POST' && pathname === '/add') {
    try {
      return redirect(res, `/items/${(await save(user, await readBody(req)))[0]}`);
    } catch (err) {
      return send(res, 400, messagePage('Not saved', err.message));
    }
  }

  if (req.method === 'POST' && pathname === '/logout') {
    db.prepare('DELETE FROM sessions WHERE hash = ?').run(tokenHash(cookie));
    return redirect(res, '/login', { 'Set-Cookie': 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  const highlight = req.method === 'POST' && pathname.match(/^\/highlights\/(\d+)\/(note|delete)$/);
  if (highlight) {
    const [, id, verb] = highlight;
    const { note } = await readBody(req);
    const mine = 'AND item_id IN (SELECT id FROM items WHERE user_id = ?)';
    if (verb === 'delete') db.prepare(`DELETE FROM highlights WHERE id = ? ${mine}`).run(Number(id), user.id);
    else db.prepare(`UPDATE highlights SET note = ? WHERE id = ? ${mine}`).run(String(note ?? '').trim().slice(0, 5000), Number(id), user.id);
    return redirect(res, '/highlights');
  }

  if (req.method === 'POST' && pathname === '/reading-test') {
    const form = await readBody(req);
    const result = form.reset ? { wpm: 230 } : grade(form);
    if (result.wpm) db.prepare('UPDATE users SET wpm = ? WHERE id = ?').run(result.wpm, user.id);
    if (form.reset) return redirect(res, '/settings#reading');
    req.user.wpm = result.wpm ?? user.wpm;
    return send(res, 200, readingTestPage({ side: sidebar(req, 'settings'), result }));
  }

  if (req.method === 'POST' && pathname === '/password') {
    if (blocked(ip)) return slowDown();
    const form = await readBody(req);
    if (!passwordMatches(user.password, form.current)) {
      fail(ip);
      return send(res, 400, await settings(req, { error: 'Your current password was wrong, so nothing changed.' }));
    }
    const problem = passwordProblem(form.password, form.confirm);
    if (problem) return send(res, 400, await settings(req, { error: problem }));
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(form.password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id); // signs out every other browser
    return redirect(res, '/settings?saved=password#account', startSession(req, user.id));
  }
  if (req.method === 'POST' && pathname === '/apikey') {
    const form = await readBody(req);
    const key = form.remove ? '' : String(form.key ?? '').trim();
    if (!form.remove && !validKey(key)) return send(res, 400, await settings(req, { error: KEY_PROBLEM }));
    db.prepare('UPDATE users SET api_key = ? WHERE id = ?').run(seal(key), user.id);
    return redirect(res, `/settings?saved=${key ? 'key' : 'key-removed'}#account`);
  }
  if (req.method === 'POST' && pathname === '/tokens') {
    const name = String((await readBody(req)).name ?? '').trim().slice(0, 60) || 'Unnamed';
    // Shown on this one page only: just its hash is kept.
    const key = `shelf_${crypto.randomBytes(32).toString('base64url')}`;
    db.prepare('INSERT INTO tokens (user_id, name, hash, created_at) VALUES (?, ?, ?, ?)')
      .run(user.id, name, tokenHash(key), new Date().toISOString());
    return send(res, 200, await settings(req, { token: key }));
  }
  const revoke = req.method === 'POST' && pathname.match(/^\/tokens\/(\d+)\/delete$/);
  if (revoke) {
    db.prepare('DELETE FROM tokens WHERE id = ? AND user_id = ?').run(Number(revoke[1]), user.id);
    return redirect(res, '/settings#tokens');
  }

  // Admin only, checked above.
  if (req.method === 'POST' && pathname === '/invites') {
    // Shown on this one page only: just its hash is kept.
    const invite = crypto.randomBytes(32).toString('base64url');
    const share = (await readBody(req)).share === '1' ? 1 : 0;
    db.prepare('INSERT INTO invites (hash, created_at, expires_at, share_key) VALUES (?, ?, ?, ?)')
      .run(tokenHash(invite), new Date().toISOString(), new Date(Date.now() + 7 * 86_400_000).toISOString(), share);
    return send(res, 200, await admin(req, { invite: `${originOf(req)}/join/${invite}` }));
  }
  const cancel = req.method === 'POST' && pathname.match(/^\/invites\/(\d+)\/delete$/);
  if (cancel) {
    db.prepare('DELETE FROM invites WHERE id = ?').run(Number(cancel[1]));
    return redirect(res, '/admin#users');
  }
  const sharing = req.method === 'POST' && pathname.match(/^\/users\/(\d+)\/share$/);
  if (sharing) {
    // ponytail: any admin can share the first admin's key; admins are trusted with the whole server anyway.
    db.prepare('UPDATE users SET shared_key = ? WHERE id = ? AND id != ?').run((await readBody(req)).share === '1' ? 1 : 0, Number(sharing[1]), ownerId());
    return redirect(res, '/admin#users');
  }
  const role = req.method === 'POST' && pathname.match(/^\/users\/(\d+)\/role$/);
  if (role) {
    if (Number(role[1]) === user.id) return send(res, 400, messagePage('Not changed', "You can't change your own role.", '/admin#users'));
    db.prepare('UPDATE users SET admin = ? WHERE id = ?').run((await readBody(req)).admin === '1' ? 1 : 0, Number(role[1]));
    return redirect(res, '/admin#users');
  }
  const resetting = req.method === 'POST' && pathname.match(/^\/users\/(\d+)\/reset$/);
  if (resetting) {
    const who = getUser(Number(resetting[1]));
    if (!who || who.id === user.id) return redirect(res, '/admin#users');
    // Shown on this one page only: just its hash is kept. Good for a day.
    const link = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO invites (hash, created_at, expires_at, user_id) VALUES (?, ?, ?, ?)')
      .run(tokenHash(link), new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString(), who.id);
    return send(res, 200, await admin(req, { reset: { name: who.name, link: `${originOf(req)}/join/${link}` } }));
  }
  const removing = req.method === 'POST' && pathname.match(/^\/users\/(\d+)\/delete$/);
  if (removing) {
    if (Number(removing[1]) === user.id) return send(res, 400, messagePage('Not removed', "You can't remove your own account.", '/admin#users'));
    removeUser(Number(removing[1]));
    return redirect(res, '/admin#users');
  }

  if (req.method === 'POST' && pathname === '/bulk') {
    const form = await readBody(req);
    const [action, one] = String(form.do ?? '').split(':');
    const ids = one ? [Number(one)]
      : Object.keys(form).filter((k) => /^sel-\d+$/.test(k)).map((k) => Number(k.slice(4)));
    bulk(user, action, ids);
    return redirect(res, next(form.back));
  }
  if (req.method === 'POST' && pathname === '/import') {
    try {
      const { file } = await readBody(req);
      if (typeof file?.text !== 'function') throw new Error('Choose a CSV file to import.');
      return send(res, 200, await settings(req, { result: importBookmarks(user, await file.text()) }));
    } catch (err) {
      return send(res, err.status || 400, messagePage('Not imported', err.message, '/settings#import'));
    }
  }

  if (req.method === 'POST' && pathname === '/update/check') {
    const { back } = await readBody(req);
    await checkForRelease();
    return redirect(res, next(back));
  }
  // All this can do is install the latest release from your own repository.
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
  const item = id && owned(Number(id), user);
  if (!item) return send(res, 404, messagePage('Not found', 'There is nothing at this address.'));
  if (req.method === 'GET' && !verb) return send(res, 200, reader(item, user.wpm));
  if (req.method !== 'POST') return send(res, 405, messagePage('Not allowed', 'Use the buttons on the item.'));

  const form = await readBody(req);
  const back = `/items/${item.id}`;
  switch (verb) {
    case 'summarise':
      try {
        update(item.id, { summary: await summarise(item.title, item.text, keyFor(user)) });
      } catch (err) {
        return send(res, 502, messagePage('Could not summarise', err.message, back));
      }
      break;
    case 'favourite': update(item.id, { favourite: item.favourite ? 0 : 1 }); break;
    case 'unread':
      update(item.id, { status: 'unread', progress: 0 });
      return redirect(res, '/');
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
  if (needsSetup()) console.log('Open Shelf in a browser to set it up.');
});
// HTTPS as well, once a certificate is in the data folder.
if (CERT) {
  const secureServer = https.createServer({ cert: CERT.cert, key: CERT.key }, onRequest);
  secureServer.listen(Number(process.env.HTTPS_PORT ?? 8443), () => console.log(`HTTPS is on (${secureServer.address().port})`));
  console.log(`The HTTPS certificate expires in ${certDaysLeft()} days.`);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
