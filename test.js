// End-to-end check against a fake Claude API, so it costs nothing to run: npm test
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extract } from './lib/extract.js';
import { parseExport } from './lib/import.js';
import { grade, PASSAGES, wordCount } from './lib/reading.js';
import { isInstagram } from './lib/video.js';
import { html } from './lib/views.js';

const paragraph = 'Reading later is a fine habit, and this sentence has enough words to count. '.repeat(12);
const page = `<html><head><title>Test article</title></head><body>
  <nav>Home About Adverts</nav>
  <article><h1>Test article</h1>
    <p>${paragraph}</p>
    <p><a href="/next">Next part</a> <a href="javascript:alert(1)">bad</a></p>
    <img src="/pic.jpg" onerror="alert(2)"><script>alert(3)</script><iframe src="https://ads.example"></iframe>
    <p style="position:fixed">${paragraph}</p>
  </article></body></html>`;

test('extract keeps the article and drops anything executable', () => {
  const out = extract(page, 'https://example.com/post');
  assert.equal(out.title, 'Test article');
  assert.match(out.content, /href="https:\/\/example\.com\/next"/);
  assert.match(out.content, /src="https:\/\/example\.com\/pic\.jpg"/);
  assert.doesNotMatch(out.content, /javascript:|onerror|<script|<iframe|style=|Adverts/);
});

test('templates escape values', () => {
  assert.equal(String(html`<p title="${'"><script>'}">${['<', html`<b>${'&'}</b>`]}</p>`),
    '<p title="&quot;&gt;&lt;script&gt;">&lt;<b>&amp;</b></p>');
});

test('only Instagram posts count as video links', () => {
  assert.ok(isInstagram('https://www.instagram.com/reel/abc123/'));
  assert.ok(isInstagram('https://instagram.com/someone/p/abc123/'));
  assert.ok(!isInstagram('https://www.instagram.com/someone/'));
  assert.ok(!isInstagram('https://instagram.com.evil.example/reel/abc/'));
});

const HEADER = 'id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite';

test('a bookmark export keeps quoted commas, quotes and line breaks', () => {
  const [row, second] = parseExport(`\uFEFF${HEADER}\r\n`
    + '1,"A, ""quoted"" title",mine,"line one\r\n\r\nline two",https://example.com/a,Recipes,"x, y",2026-01-02T03:04:05Z,,marked,true\r\n'
    + '2,Plain,,,https://example.com/b,Unsorted,,,,,false\r\n');
  assert.equal(row.title, 'A, "quoted" title');
  assert.equal(row.excerpt, 'line one\n\nline two');
  assert.equal(row.note, 'mine\n\nmarked');
  assert.equal(row.tags, 'Recipes,x, y');
  assert.ok(row.favourite);
  assert.equal(second.tags, ',');
  assert.throws(() => parseExport('a,b\n1,2'), /url/);
});

const noOpenssl = (() => {
  try { execFileSync('openssl', ['version']); return false; } catch { return 'openssl not found'; }
})();

test('serves HTTPS once a certificate is in the data folder', { skip: noOpenssl }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rl-tls-'));
  mkdirSync(path.join(dir, 'certs'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
    '-keyout', path.join(dir, 'certs', 'key.pem'), '-out', path.join(dir, 'certs', 'fullchain.pem')], { stdio: 'ignore' });
  const app = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname,
    env: { ...process.env, PORT: '0', HTTPS_PORT: '0', DATA_DIR: dir, UPDATE_DIR: dir, APP_PASSWORD: 'correct-horse' },
  });
  t.after(async () => {
    app.kill();
    await once(app, 'exit');
    await rm(dir, { recursive: true, force: true });
  });
  let log = '';
  while (!/HTTPS is on \(\d+\)/.test(log)) log += (await once(app.stdout, 'data'))[0];
  const plain = `http://127.0.0.1:${log.match(/port (\d+)/)[1]}`;
  assert.equal((await fetch(`${plain}/health`)).status, 200, 'health checks still work over plain HTTP');
  const moved = await fetch(`${plain}/login?next=%2F`, { redirect: 'manual' });
  assert.equal(moved.headers.get('location'), 'https://127.0.0.1/login?next=%2F', 'everything else goes to HTTPS');
  const req = https.request({
    host: '127.0.0.1', port: log.match(/HTTPS is on \((\d+)\)/)[1], path: '/login', method: 'POST',
    rejectUnauthorized: false, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  req.end('name=admin&password=correct-horse');
  const [res] = await once(req, 'response');
  res.resume();
  assert.match(res.headers['set-cookie'][0], /; Secure/);
  assert.equal(res.headers['strict-transport-security'], 'max-age=31536000');
});

test('accounts: set up, invite someone, keep reading lists apart', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rl-setup-'));
  const { APP_PASSWORD, ANTHROPIC_API_KEY, ...env } = process.env;
  const app = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname, env: { ...env, PORT: '0', DATA_DIR: dir, UPDATE_DIR: dir, GITHUB_REPO: '', SETUP_CODE: 'open-sesame' },
  });
  t.after(async () => {
    app.kill();
    await once(app, 'exit');
    await rm(dir, { recursive: true, force: true });
  });
  let log = '';
  while (!/set it up/.test(log)) log += (await once(app.stdout, 'data'))[0];
  const base = `http://127.0.0.1:${log.match(/port (\d+)/)[1]}`;
  const go = (url, form, cookie = '') => fetch(base + url, {
    redirect: 'manual', headers: { cookie }, ...(form && { method: 'POST', body: new URLSearchParams(form) }),
  });
  const cookieOf = (res) => res.headers.get('set-cookie')?.match(/session=\w+/)[0];

  assert.equal((await go('/')).headers.get('location'), '/setup', 'nothing works until it is set up');
  const setup = { name: 'owner', password: 'first-pass', confirm: 'first-pass', key: 'sk-ant-test-0123456789abcdefghij', code: 'open-sesame' };
  assert.match(await (await go('/setup')).text(), /Setup code/, 'the form asks for the code');
  assert.equal((await go('/setup', { ...setup, code: 'guess' })).status, 400, 'a wrong code makes no account');
  assert.equal((await go('/setup', { ...setup, code: '' })).status, 400, 'nor does a missing one');
  assert.equal((await go('/setup', { ...setup, confirm: 'other-pass' })).status, 400);
  assert.equal((await go('/setup', { ...setup, key: 'not-a-key' })).status, 400);
  assert.equal((await go('/setup', { ...setup, name: 'no spaces' })).status, 400);
  const done = await go('/setup', setup);
  assert.equal(done.headers.get('location'), '/');
  let cookie = cookieOf(done);
  assert.equal((await go('/setup')).headers.get('location'), '/', 'setup only runs once');
  assert.match(await (await go('/settings', null, cookie)).text(), /Saved here, ending in ghij/);
  const stored = () => new DatabaseSync(path.join(dir, 'readlater.db'), { readOnly: true })
    .prepare('SELECT api_key FROM users ORDER BY id').all().map((r) => r.api_key);
  assert.ok(stored().every((k) => k.startsWith('enc:') && !k.includes('ghij')), 'the key is encrypted in the database');
  assert.ok(existsSync(path.join(dir, 'secret.key')), 'with a key kept apart from it');

  assert.equal((await go('/password', { current: 'wrong-pass', password: 'second-pass', confirm: 'second-pass' }, cookie)).status, 400);
  const changed = await go('/password', { current: 'first-pass', password: 'second-pass', confirm: 'second-pass' }, cookie);
  assert.equal(changed.headers.get('location'), '/settings?saved=password#account');
  assert.match((await go('/settings', null, cookie)).headers.get('location'), /^\/login/, 'the old session is signed out');
  assert.equal((await go('/login', { name: 'owner', password: 'first-pass' })).status, 401);
  assert.equal((await go('/login', { name: 'nobody', password: 'second-pass' })).status, 401);
  cookie = cookieOf(await go('/login', { name: 'OWNER', password: 'second-pass' }));
  assert.match(await (await go('/settings?saved=password', null, cookie)).text(), /Password changed/);

  assert.equal((await go('/apikey', { key: 'bad' }, cookie)).status, 400);
  assert.equal((await go('/apikey', { remove: '1' }, cookie)).headers.get('location'), '/settings?saved=key-removed#account');
  assert.match(await (await go('/settings', null, cookie)).text(), /Not set, so summaries/);

  // Inviting someone. The link works once, and only for the account it makes.
  const invite = (await (await go('/invites', {}, cookie)).text()).match(/data-copy="http:\/\/[^"]+(\/join\/[\w-]{43})"/)[1];
  assert.equal((await go(invite)).status, 200);
  const join = { name: 'guest', password: 'guest-pass', confirm: 'guest-pass', admin: '1' };
  assert.equal((await go(invite, { ...join, name: 'Owner' })).status, 400, 'usernames are unique, whatever the case');
  const joined = await go(invite, join);
  assert.equal(joined.headers.get('location'), '/');
  const guest = cookieOf(joined);
  assert.equal((await go(invite)).status, 404, 'an invite works once');
  assert.equal((await go(`/join/${'x'.repeat(43)}`)).status, 404);

  const add = (who, url) => go('/add', { url, html: page }, who);
  const ownerItem = (await add(cookie, 'https://example.com/a')).headers.get('location');
  const guestItem = (await add(guest, 'https://example.com/a')).headers.get('location');
  assert.notEqual(ownerItem, guestItem, 'the same link can be in both lists');
  assert.equal((await go(ownerItem, null, guest)).status, 404, "nobody can open someone else's item");
  assert.equal((await go(`/thumb/${ownerItem.split('/')[2]}`, null, guest)).status, 404);
  assert.equal((await go(`${ownerItem}/delete`, {}, guest)).status, 404);
  assert.equal((await go('/bulk', { do: `delete:${ownerItem.split('/')[2]}` }, guest)).status, 303);
  assert.equal((await go(ownerItem, null, cookie)).status, 200, 'bulk actions skip other people\'s items');
  assert.equal(JSON.parse(await (await go('/export.json', null, guest)).text()).length, 1);
  for (const url of ['/update', '/update/progress', '/backup', '/admin', '/settings']) {
    const res = await go(url, null, guest);
    if (url === '/settings') assert.doesNotMatch(await res.text(), /href="\/admin"|Create invite link|Storage used/, 'only the admin sees the server');
    else assert.equal(res.status, 403, `${url} is for the admin only`);
  }
  assert.equal((await go('/invites', {}, guest)).status, 403);
  assert.match(await (await go('/', null, guest)).text(), /Test article/);

  // The admin can share their key without the other person seeing any of it.
  await go('/apikey', { key: setup.key }, cookie);
  const settingsPage = await (await go('/admin', null, cookie)).text();
  assert.match(await (await go('/settings', null, cookie)).text(), /href="\/admin"/, 'the admin has a link to Admin');
  assert.doesNotMatch(await (await go('/settings', null, cookie)).text(), /Storage used/, 'Settings is only about your own account');
  assert.match(settingsPage, /<b>guest<\/b>[\s\S]*Member[\s\S]*Just now/, 'the guest is listed with when they were last active');
  const guestId = settingsPage.match(/action="\/users\/(\d+)\/delete"/)[1];
  assert.match(await (await go('/settings', null, guest)).text(), /Not set, so summaries/, 'not shared until the admin says so');
  assert.equal((await go(`/users/${guestId}/share`, { share: '1' }, guest)).status, 403, 'only the admin shares their key');
  assert.equal((await go(`/users/${guestId}/share`, { share: '1' }, cookie)).status, 303);
  assert.match(await (await go('/admin', null, cookie)).text(), /Uses your Claude key[\s\S]*Stop sharing my key/);
  const guestSettings = await (await go('/settings', null, guest)).text();
  assert.match(guestSettings, /The admin shares their key with you/);
  assert.doesNotMatch(guestSettings, /ghij|sk-ant-test/, "none of the admin's key reaches them");
  await go(`/users/${guestId}/share`, { share: '0' }, cookie);
  assert.match(await (await go('/settings', null, guest)).text(), /Not set, so summaries/, 'sharing can be stopped');
  // Ticking "Let them use my Claude key" on an invite shares it from the moment they join.
  const adminPage = await (await go('/admin', null, cookie)).text();
  assert.match(adminPage, /name="share" value="1"/, 'the admin has a key, so the invite offers to share it');
  const sharedInvite = (await (await go('/invites', { share: '1' }, cookie)).text()).match(/data-copy="http:\/\/[^"]+(\/join\/[\w-]{43})"/)[1];
  assert.match(await (await go('/admin', null, cookie)).text(), /uses your Claude key/, 'the pending invite says so');
  const friend = cookieOf(await go(sharedInvite, { name: 'friend', password: 'friend-pass', confirm: 'friend-pass' }));
  const friendSettings = await (await go('/settings', null, friend)).text();
  assert.match(friendSettings, /The admin shares their key with you/);
  assert.doesNotMatch(friendSettings, /ghij|sk-ant-test/, "they still can't see it");
  assert.match(await (await go('/admin', null, cookie)).text(), /<b>friend<\/b>[\s\S]*Uses your Claude key/);

  // Roles, and password reset links made by the admin.
  const friendId = (await (await go('/admin', null, cookie)).text()).match(/<b>friend<\/b>[\s\S]*?action="\/users\/(\d+)\/role"/)[1];
  assert.equal((await go('/users/1/role', { admin: '0' }, cookie)).status, 400, "the admin can't demote themself");
  assert.equal((await go(`/users/${friendId}/role`, { admin: '1' }, guest)).status, 403, 'only an admin changes roles');
  assert.equal((await go(`/users/${friendId}/role`, { admin: '1' }, cookie)).status, 303);
  assert.equal((await go('/admin', null, friend)).status, 200, 'a new admin can open Admin');
  assert.doesNotMatch(await (await go('/settings', null, friend)).text(), /ghij|sk-ant-test/, "being made admin doesn't show them the key");
  await go(`/users/${friendId}/role`, { admin: '0' }, cookie);
  assert.equal((await go('/admin', null, friend)).status, 403, 'a member again can not');
  const resetLink = (await (await go(`/users/${friendId}/reset`, {}, cookie)).text()).match(/data-copy="http:\/\/[^"]+(\/join\/[\w-]{43})"/)[1];
  assert.doesNotMatch(await (await go('/admin', null, cookie)).text(), /Pending invite/, "a reset link isn't listed as an invite");
  assert.match(await (await go(resetLink)).text(), /new password for <b>friend<\/b>/);
  assert.equal((await go(resetLink, { password: 'short', confirm: 'short' })).status, 400);
  const reset = await go(resetLink, { name: 'owner', password: 'friend-new-pass', confirm: 'friend-new-pass' });
  assert.equal(reset.headers.get('location'), '/');
  assert.match((await go('/settings', null, friend)).headers.get('location'), /^\/login/, 'their old sessions end');
  assert.equal((await go(resetLink)).status, 404, 'a reset link works once');
  assert.ok(cookieOf(await go('/login', { name: 'friend', password: 'friend-new-pass' })), 'the new password works');
  assert.ok(cookieOf(await go('/login', { name: 'owner', password: 'second-pass' })), "nobody else's password changed");

  // Removing someone removes everything of theirs.
  assert.doesNotMatch(settingsPage, /action="\/users\/1\/delete"/, "the admin can't remove themself");
  assert.equal((await go(`/users/${guestId}/delete`, {}, cookie)).status, 303);
  assert.match((await go('/', null, guest)).headers.get('location'), /^\/login/, 'their sessions end');
  assert.equal((await go('/login', { name: 'guest', password: 'guest-pass' })).status, 401);
});

// Replies to any Messages request with the given text, streamed the way the API does it.
function fakeClaude(reply, seen) {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ headers: req.headers, body: JSON.parse(body) });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      event('message_start', {
        message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } },
      });
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } });
      event('content_block_stop', { index: 0 });
      event('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } });
      event('message_stop', {});
      res.end();
    });
  });
}

test('server: sign in, save, read, summarise, organise, delete', async (t) => {
  const seen = [];
  const claude = fakeClaude('A short summary.\n• <b>point</b>', seen).listen(0);
  await once(claude, 'listening');
  const dir = await mkdtemp(path.join(tmpdir(), 'rl-test-'));
  mkdirSync(path.join(dir, 'backups'));
  for (let day = 1; day <= 8; day++) await writeFile(path.join(dir, 'backups', `shelf-2020-01-0${day}.db`), '');
  // A stand-in for GitHub, where v99.0.0 is the latest release.
  const github = http.createServer((req, res) => {
    const found = req.url === '/repos/me/shelf/releases/latest';
    res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(found ? { tag_name: 'v99.0.0', body: 'Lots <b>new</b>' } : {}));
  }).listen(0);
  await once(github, 'listening');
  const app = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env, PORT: '0', DATA_DIR: dir, UPDATE_DIR: dir, APP_PASSWORD: 'correct-horse', TRUST_PROXY: '1',
      GITHUB_REPO: 'me/shelf', GITHUB_API: `http://127.0.0.1:${github.address().port}`,
      ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}`,
    },
  });
  t.after(async () => {
    app.kill();
    await once(app, 'exit');
    claude.close();
    github.close();
    await rm(dir, { recursive: true, force: true });
  });
  const [line] = await once(app.stdout, 'data');
  const base = `http://127.0.0.1:${String(line).match(/port (\d+)/)[1]}`;

  const call = (url, options = {}) => fetch(base + url, { redirect: 'manual', ...options });
  const backups = readdirSync(path.join(dir, 'backups'));
  assert.equal(backups.length, 7, 'seven backups are kept');
  assert.ok(backups.includes(`shelf-${new Date().toISOString().slice(0, 10)}.db`) && !backups.includes('shelf-2020-01-02.db'));
  let key;
  const api = (body, token = key) => call('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

  assert.equal((await call('/')).status, 303, 'signed-out visitors are sent to sign in');
  // APP_PASSWORD from before 1.8 becomes the "admin" account.
  const login = await call('/login', { method: 'POST', body: new URLSearchParams({ name: 'admin', password: 'correct-horse', next: '//evil.example' }) });
  assert.equal(login.headers.get('location'), '/', 'no open redirect');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const newToken = (headers) => call('/tokens', { method: 'POST', headers, body: new URLSearchParams({ name: 'Test browser' }) });
  assert.equal((await newToken({})).status, 303, 'only a signed-in browser can make a token');
  key = (await (await newToken({ cookie })).text()).match(/data-copy="(shelf_[\w-]{43})"/)[1];
  assert.equal((await call('/', { headers: { Authorization: `Bearer ${key}` } })).status, 303, 'a token cannot read anything');

  assert.equal((await api({ url: 'https://example.com/post' }, 'wrong')).status, 401);
  assert.equal((await api({ url: 'https://example.com/post' }, 'correct-horse')).status, 401, 'the password is not a token');
  assert.equal((await api({ url: 'file:///etc/passwd' })).status, 400);

  const saved = await (await api({ url: 'https://example.com/post?utm_source=x', html: page, tags: 'News, #Tech' })).json();
  assert.equal(saved.state, 'ready');
  assert.equal(saved.before, false);
  const again = await (await api({ url: 'https://example.com/post', tags: 'later' })).json();
  assert.equal(again.id, saved.id, 'saving again keeps the same item');
  assert.ok(again.before && /later/.test(again.tags), 'and adds the tag, for the popup');
  assert.deepEqual(Object.keys(again).sort(), ['before', 'created_at', 'error', 'favourite', 'id', 'progress', 'site', 'state', 'tags', 'title', 'words'],
    "a token gets nothing beyond the page it saved");
  assert.equal((await (await api({ url: 'https://example.com/post', html: page })).json()).id, saved.id, 'no duplicates');
  const empty = await (await api({ url: 'https://example.com/post', html: '<html><body></body></html>' })).json();
  assert.equal(empty.state, 'ready', 'a re-save with no text keeps the earlier copy');

  const signIn = (password, next = '/', from = '10.0.0.1') => call('/login', {
    method: 'POST', headers: { 'X-Forwarded-For': from }, body: new URLSearchParams({ name: 'admin', password, next }),
  });
  for (const bad of ['/\t/evil.example', '/\\evil.example', 'https://evil.example']) {
    assert.equal((await signIn('correct-horse', bad)).headers.get('location'), '/', `no open redirect: ${JSON.stringify(bad)}`);
  }
  assert.equal((await signIn('correct-horse', '/?view=all&q=a+b%20c')).headers.get('location'), '/?view=all&q=a+b%20c');
  for (let i = 0; i < 10; i++) await signIn('nope', '/', 'spoofed, 10.0.0.2');
  assert.equal((await signIn('correct-horse', '/', '10.0.0.2')).status, 429, 'the guesser is locked out');
  assert.equal((await signIn('correct-horse', '/', '10.0.0.3')).status, 303, 'other visitors are not');
  const get = async (url) => (await call(url, { headers: { cookie } })).text();
  const post = (url, form = {}) => call(url, { method: 'POST', headers: { cookie }, body: new URLSearchParams(form) });

  assert.match(await get('/'), /Test article/);
  assert.match(await get('/?view=all&tag=tech'), /Test article/);
  assert.match(await get('/?view=all&q=fine+habit'), /Test article/);
  assert.match(await get('/?view=all&q=%25'), /Nothing here/, 'search wildcards are literal');
  assert.match(await get('/save?text=Look+https%3A%2F%2Finstagram.com%2Freel%2Fx'), /value="https:\/\/instagram\.com\/reel\/x"/);

  const item = `/items/${saved.id}`;
  assert.equal((await post(`${item}/summarise`)).status, 303);
  const reader = await get(item);
  assert.match(reader, /A short summary/);
  assert.match(reader, /&lt;b&gt;point/, 'model output is escaped');
  assert.equal(seen[0].body.model, 'claude-opus-5-5');
  assert.equal(seen[0].body.fallbacks, 'default');
  assert.match(seen[0].body.messages[0].content, /fine habit/);

  // reading progress and highlights
  assert.equal((await post(`${item}/progress`, { progress: '40' })).status, 204);
  assert.match(await get('/?view=progress'), /Test article[\s\S]*40% read/);
  assert.match(await get(item), /aria-label="Mark as unread"/, 'a started article can be marked unread');
  await post(`${item}/archive`, {});
  assert.equal((await post(`${item}/unread`, {})).headers.get('location'), '/', 'Mark as unread goes back to the list');
  assert.doesNotMatch(await get('/?view=progress'), /Test article/, 'and starts it again from 0%');
  assert.match(await get('/'), /Test article/, 'out of the archive');
  assert.equal((await post(`${item}/progress`, { progress: '40' })).status, 204);
  assert.equal((await post(`${item}/highlight`, { quote: ' ' })).status, 400);
  assert.equal((await post(`${item}/highlight`, { quote: 'a fine <habit>', note: 'mine' })).status, 204);
  assert.match(await get(item), /data-quote="a fine &lt;habit&gt;" data-note="mine"/);
  assert.match(await get('/highlights'), /1 highlight and 1 note across 1 article/);
  assert.match(await get('/?view=all&q=%3Chabit%3E'), /Test article/, 'search covers highlights');
  assert.match(await get('/highlights.md'), /> a fine <habit>\n\nmine/);
  assert.equal(JSON.parse(await get('/export.json'))[0].highlights[0].note, 'mine');
  const mark = (await get('/highlights')).match(/\/highlights\/(\d+)\/delete/)[1];
  await post(`/highlights/${mark}/note`, { note: 'changed' });
  assert.match(await get('/highlights?notes=1'), /changed/);

  const backup = await call('/backup', { headers: { cookie } });
  assert.equal(Buffer.from(await backup.arrayBuffer()).toString('latin1', 0, 15), 'SQLite format 3');
  for (const url of ['/settings', '/admin', '/save', '/?sort=short', '/?sort=__proto__', '/?view=favourites']) {
    assert.equal((await call(url, { headers: { cookie } })).status, 200, url);
  }
  for (const font of ['inter', 'serif', 'serif-italic']) {
    assert.equal((await call(`/static/${font}.woff2`)).status, 200, font);
  }
  for (const url of ['/export.json', '/backup', '/highlights', '/settings']) {
    assert.equal((await call(url)).status, 303, `${url} needs a sign-in`);
  }

  await post(`${item}/favourite`);
  assert.equal((await post(`${item}/archive`, { stay: '1' })).headers.get('location'), item);
  await post(`${item}/archive`);
  await post(`${item}/archive`);
  assert.doesNotMatch(await get('/'), /Test article/);
  assert.match(await get('/?view=archive'), /Test article[\s\S]*class="iconbtn fav"/);
  await post(`/highlights/${mark}/delete`);
  assert.match(await get('/highlights'), /0 highlights/);
  await post(`${item}/highlight`, { quote: 'goes with the article' });
  await post(`${item}/delete`);
  assert.match(await get('/?view=all'), /Nothing here/);
  const later = await (await api({ url: 'https://example.com/other', html: page })).json();
  assert.ok(later.id > saved.id, 'a deleted item never hands its id to the next one');
  assert.match(await get('/highlights'), /0 highlights/, 'highlights go with the article');
  await post(`/items/${later.id}/progress`, { progress: '100', archive: '1' });
  assert.match(await get('/?view=archive'), new RegExp(`/items/${later.id}"`), 'finished articles can archive themselves');
  await post('/bulk', { do: `favourite:${later.id}` });
  assert.match(await get('/?view=favourites'), new RegExp(`/items/${later.id}"`));

  const picture = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x360', '-frames:v', '1',
    '-c:v', 'png', '-f', 'image2pipe', 'pipe:1']);
  const site = http.createServer((req, res) => {
    if (req.url === '/cover.png') return res.writeHead(200, { 'Content-Type': 'image/png' }).end(picture);
    res.writeHead(req.url === '/gone' ? 404 : 200, { 'Content-Type': 'text/html' });
    res.end(page);
  }).listen(0);
  await once(site, 'listening');
  t.after(() => site.close());
  const origin = `http://127.0.0.1:${site.address().port}`;
  const csv = [
    HEADER,
    `1,My own title,,Short blurb,${origin}/imported,Recipes,,2025-03-04T00:00:00Z,${origin}/cover.png,,true`,
    `2,Dead link,,Still worth keeping,${origin}/gone,Unsorted,,,,,false`,
    '3,A reel,,"Caption line one\nline two",https://www.instagram.com/reel/abc123/,Unsorted,,,,,false',
    '4,Not a link,,,javascript:alert(1),Unsorted,,,,,false',
  ].join('\n');
  const upload = async () => {
    const form = new FormData();
    form.set('file', new Blob([csv], { type: 'text/csv' }), 'export.csv');
    return (await call('/import', { method: 'POST', headers: { cookie }, body: form })).text();
  };
  const claudeCalls = seen.length;
  assert.match(await upload(), /Added 3\. Already saved: 0\. Skipped 1/);
  assert.match(await upload(), /Added 0\. Already saved: 3\./);
  const idOf = async (title) => (await get('/?view=all')).match(new RegExp(`href="(/items/\\d+)">(?:★ )?${title}<`))[1];
  const good = await idOf('My own title');
  for (let i = 0; i < 100 && !(await get(good)).includes('fine habit'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(await get(good), /<h1>My own title<\/h1>[\s\S]*fine habit/);
  assert.match(await get('/?view=all&tag=recipes'), /4 Mar.{0,6} 2025/);
  const dead = await get(await idOf('Dead link'));
  assert.match(dead, /Still worth keeping[\s\S]*Fetch article/);
  assert.doesNotMatch(dead, /class="error"/);
  const reel = await get(await idOf('A reel'));
  assert.match(reel, /Caption line one\nline two[\s\S]*Analyse with Claude/);
  assert.equal(seen.length, claudeCalls, 'importing never calls Claude');

  await post(`${good}/tags`, { tags: 'recipes', add: 'news' });
  assert.match(await get('/'), /class="tagbar"[\s\S]*<\/span>news<\/a>[\s\S]*<\/span>recipes<\/a>/);
  assert.match(await get(good), /value="recipes, news"/);
  assert.match(await get(await idOf('Dead link')), /name="add" value="news"/);

  const until = async (url, pattern) => {
    for (let i = 0; i < 100 && !pattern.test(await get(url)); i++) await new Promise((r) => setTimeout(r, 50));
    assert.match(await get(url), pattern);
  };
  const thumb = good.replace('items', 'thumb');
  await until('/?view=all', new RegExp(`<img src="${thumb}"`));
  const served = await call(thumb, { headers: { cookie } });
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.equal((await call(thumb)).status, 303, 'pictures need a sign-in');

  const id = (path) => path.split('/').pop();
  const dead2 = await idOf('Dead link');
  const bulkPost = (form) => post('/bulk', { back: '/?view=all', ...form });
  const before = seen.length;
  const ticked = { do: 'summarise', [`sel-${id(good)}`]: 'on', [`sel-${id(dead2)}`]: 'on' };
  assert.equal((await bulkPost(ticked)).headers.get('location'), '/?view=all');
  await until('/?view=all', /Summary failed: The article text could not be fetched/);
  await until(good, /A short summary/);
  await bulkPost(ticked);
  assert.equal(seen.length, before + 1, 'one call: failed items never reach Claude, done ones are not repeated');

  await bulkPost({ do: `archive:${id(good)}`, [`sel-${id(dead2)}`]: 'on' });
  assert.match(await get('/?view=archive'), /My own title/);
  assert.doesNotMatch(await get('/?view=archive'), /Dead link/, 'a row button acts on that row only');
  await bulkPost({ do: 'unarchive', [`sel-${id(good)}`]: 'on' });
  assert.doesNotMatch(await get('/?view=archive'), /My own title/);
  await bulkPost({ do: 'delete', [`sel-${id(good)}`]: 'on', [`sel-${id(dead2)}`]: 'on' });
  assert.doesNotMatch(await get('/?view=all'), /My own title|Dead link/);
  assert.equal((await call(thumb, { headers: { cookie } })).status, 404, 'the picture goes with the item');
  await upload(); // put them back for the checks below

  assert.equal((await post('/update/check', { back: '/update' })).headers.get('location'), '/update');
  assert.match(await get('/'), /Shelf v99\.0\.0 is available/, 'a banner shows on every page');
  assert.match(await get('/admin'), /Shelf v99\.0\.0 is ready to install<\/b>\s*<p>Lots &lt;b&gt;new&lt;\/b&gt;<\/p>[\s\S]*Checked just now/);
  assert.match(await get('/update'), /Lots &lt;b&gt;new&lt;\/b&gt;[\s\S]*set up on this server yet/, 'release notes are shown as text');
  assert.equal((await post('/update')).status, 409, 'nothing is accepted without an updater');
  await writeFile(path.join(dir, 'alive'), '');
  assert.equal((await post('/update')).status, 303);
  assert.equal(await readFile(path.join(dir, 'install-request'), 'utf8'), 'v99.0.0\n', 'only the release tag is handed over');
  assert.match(await get('/update'), /Installing v99\.0\.0\. Waiting for the updater/);
  assert.equal((await post('/update')).status, 409, 'one update at a time');
  // The page follows the updater's steps and log.
  await writeFile(path.join(dir, 'status.txt'), 'Step 2 of 5: Building v99.0.0.');
  await writeFile(path.join(dir, 'build.log'), `${'early line\n'.repeat(50)}#5 RUN npm ci <b>\n`);
  const progress = await (await call('/update/progress', { headers: { cookie } })).json();
  assert.equal(progress.pending, true);
  assert.equal(progress.message, 'Step 2 of 5: Building v99.0.0.');
  assert.equal(progress.log.split('\n').length, 40, 'only the end of the log');
  assert.match(await get('/update'), /<progress max="5" value="2">[\s\S]*#5 RUN npm ci &lt;b&gt;/);
  const elsewhere = { cookie, 'Sec-Fetch-Site': 'same-site', Origin: 'https://other.example' };
  assert.equal((await call('/add', { method: 'POST', headers: elsewhere, body: new URLSearchParams({ url: 'https://example.com/x' }) })).status, 403,
    'a form on another site cannot post here');
  assert.equal((await call('/bulk', { method: 'POST', headers: { cookie, 'Sec-Fetch-Site': 'same-origin' }, body: new URLSearchParams({ do: '' }) })).status, 303, 'its own pages still can');
  const listed = await get('/settings');
  assert.match(listed, /Test browser[\s\S]*last used/);
  assert.doesNotMatch(listed, new RegExp(key), 'a token is only shown when it is made');
  await post(listed.match(/\/tokens\/\d+\/delete/)[0]);
  assert.equal((await api({ url: 'https://example.com/post' })).status, 401, 'a revoked token stops working');
  assert.match(await get('/reading-test'), /data-readtest/);
  const done = await (await post('/reading-test', { passage: '0', seconds: '60', q0: '1', q1: '0', q2: '2' })).text();
  assert.match(done, new RegExp(`You read at ${wordCount(PASSAGES[0])} words per minute`));
  assert.match(await get('/settings'), new RegExp(`Based on ${wordCount(PASSAGES[0])} words per minute`));
  await post('/reading-test', { reset: '1' });
  assert.match(await get('/settings'), /Based on 230 words per minute/);
  assert.match((await post('/logout')).headers.get('set-cookie'), /Max-Age=0/);
});

test('an invited user cannot reach the private network or use the Instagram cookies', async (t) => {
  let hits = 0;
  const internal = http.createServer((req, res) => {
    hits++;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<article><h1>Router</h1><p>${'PRIVATE-PAGE '.repeat(60)}</p></article>`);
  }).listen(0);
  await once(internal, 'listening');
  const dir = await mkdtemp(path.join(tmpdir(), 'rl-guest-'));
  // A stand-in for yt-dlp that notes what it was asked to do.
  const args = path.join(dir, 'yt-dlp.log');
  await writeFile(path.join(dir, 'yt-dlp'), `#!/bin/sh\necho "$@" >> "${args}"\nexit 1\n`, { mode: 0o755 });
  await writeFile(path.join(dir, 'cookies.txt'), '# Netscape HTTP Cookie File\n');
  const app = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname,
    env: { ...process.env, PORT: '0', DATA_DIR: dir, GITHUB_REPO: '', PATH: `${dir}${path.delimiter}${process.env.PATH}` },
  });
  t.after(async () => {
    app.kill();
    await once(app, 'exit');
    internal.close();
    await rm(dir, { recursive: true, force: true });
  });
  const [line] = await once(app.stdout, 'data');
  const base = `http://127.0.0.1:${String(line).match(/port (\d+)/)[1]}`;
  const post = (url, form, cookie = '') => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams(form) });
  const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
  const account = (name) => ({ name, password: 'long-enough', confirm: 'long-enough', key: `sk-ant-${'x'.repeat(30)}` });
  const admin = cookieOf(await post('/setup', account('owner')));
  const invite = (await (await post('/invites', {}, admin)).text()).match(/\/join\/([\w-]{43})/)[1];
  const guest = cookieOf(await post(`/join/${invite}`, account('guest')));
  const read = async (url, cookie) => (await fetch(base + (await post('/add', { url }, cookie)).headers.get('location'), { headers: { cookie } })).text();

  const home = `127.0.0.1:${internal.address().port}`;
  for (const url of [`http://${home}/`, `http://localhost:${internal.address().port}/a`, `http://[::ffff:127.0.0.1]:${internal.address().port}/`]) {
    assert.doesNotMatch(await read(url, guest), /PRIVATE-PAGE/, url);
  }
  // A page sent by the extension can still name a picture on the private network.
  const token = (await (await post('/tokens', { name: 't' }, guest)).text()).match(/shelf_[\w-]{43}/)[0];
  await fetch(`${base}/api/save`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ url: `http://${home}/b`, html: `<meta property="og:image" content="http://${home}/cam.jpg"><article><p>${paragraph}</p></article>` }),
  });
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(hits, 0, 'nothing inside the network was contacted for the guest');
  assert.match(await read(`http://${home}/mine`, admin), /PRIVATE-PAGE/, 'the admin can still save local pages');

  const downloads = async (cookie, code) => {
    await rm(args, { force: true });
    await post('/add', { url: `https://www.instagram.com/reel/${code}/` }, cookie);
    for (let i = 0; i < 50 && !existsSync(args); i++) await new Promise((done) => setTimeout(done, 100));
    return readFile(args, 'utf8');
  };
  assert.doesNotMatch(await downloads(guest, 'abc'), /--cookies/);
  assert.match(await downloads(admin, 'def'), /--cookies/);
});

test('the reading test gives a speed only for a believable read that was understood', () => {
  const right = { passage: '0', seconds: '60', q0: '1', q1: '0', q2: '2' };
  assert.equal(grade(right).wpm, wordCount(PASSAGES[0]));
  assert.equal(grade({ ...right, q2: '0' }).correct, 2);
  assert.match(grade({ ...right, q1: '1', q2: '0' }).problem, /1 of 3/);
  assert.match(grade({ ...right, seconds: '2' }).problem, /doesn't look like/);
  assert.match(grade({ ...right, seconds: '' }).problem, /incomplete/);
  assert.match(grade({ passage: '9', seconds: '60' }).problem, /incomplete/);
});

test('saved Claude keys are sealed, and plain ones from older versions are sealed on start', async (t) => {
  process.env.SECRET_KEY = 'test-secret';
  const { seal, reveal } = await import('./lib/secret.js');
  const sealed = seal('sk-ant-abc');
  assert.match(sealed, /^enc:/);
  assert.equal(reveal(sealed), 'sk-ant-abc');
  assert.equal(reveal('sk-ant-old'), 'sk-ant-old', 'a plain key from before still works');
  assert.equal(reveal(sealed.slice(0, -4) + 'AAAA'), '', 'a damaged one counts as no key');
  assert.equal(seal(''), '');

  const dir = await mkdtemp(path.join(tmpdir(), 'rl-seal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { APP_PASSWORD, ANTHROPIC_API_KEY, SETUP_CODE, ...env } = process.env;
  const run = async (after) => {
    const app = spawn(process.execPath, ['server.js'], {
      cwd: import.meta.dirname, env: { ...env, PORT: '0', DATA_DIR: dir, UPDATE_DIR: dir, GITHUB_REPO: '' },
    });
    let log = '';
    while (!/set it up|Shelf is/.test(log)) log += (await once(app.stdout, 'data'))[0];
    try { await after(`http://127.0.0.1:${log.match(/port (\d+)/)[1]}`); } finally { app.kill(); await once(app, 'exit'); }
  };
  await run((base) => fetch(base + '/setup', { method: 'POST', redirect: 'manual', body: new URLSearchParams({
    name: 'owner', password: 'first-pass', confirm: 'first-pass', key: 'sk-ant-test-0123456789abcdefghij' }) }));
  const open = () => new DatabaseSync(path.join(dir, 'readlater.db'));
  let db = open();
  db.prepare('UPDATE users SET api_key = ?').run('sk-ant-plain-0123456789abcdefghij'); // as an older version saved it
  db.close();
  await run(async (base) => assert.equal((await fetch(base + '/health')).status, 200));
  db = open();
  const [{ api_key }] = db.prepare('SELECT api_key FROM users').all();
  db.close();
  assert.match(api_key, /^enc:/, 'the plain key was sealed when the app started');
  assert.doesNotMatch(await readFile(path.join(dir, 'readlater.db'), 'latin1'), /plain-0123456789/, 'and no plain copy is left in the file');
});
