import { request, serverAddress } from './api.js';

const $ = (id) => document.getElementById(id);
const tick = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#2e8063"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function say(text, ok) {
  $('status').hidden = !text;
  $('status').className = `connected ${ok ? 'ok' : 'bad'}`;
  $('status').innerHTML = ok ? tick : '';
  $('status').append(text);
}

// The saved token is never put back on the page.
function showSaved(server) {
  $('key').value = '';
  $('key').required = !server;
  $('key').placeholder = server ? 'Saved. Paste a new one to replace it.' : 'Paste token';
  $('open').hidden = !server;
  if (server) $('open').href = server;
}

// Give up access to every site apart from the one in use.
async function forgetSites(keep) {
  const { origins = [] } = await chrome.permissions.getAll();
  const stale = origins.filter((o) => o !== keep);
  if (stale.length) await chrome.permissions.remove({ origins: stale }).catch(() => {});
}

const { server = '', key, menu = true } = await chrome.storage.local.get(['server', 'key', 'menu']);
$('server').value = server;
$('menu').checked = menu;
$('version').textContent = `Extension v${chrome.runtime.getManifest().version}`;
const [command] = await chrome.commands.getAll();
$('keys').replaceChildren(...(command?.shortcut ? command.shortcut.split('+') : ['Not set'])
  .map((k) => Object.assign(document.createElement('kbd'), { textContent: k })));
showSaved(key ? server : '');
if (key) {
  request(server, key, '/api/ping').then(
    () => say(`Connected to ${new URL(server).host}`, true),
    (err) => say(err.message, false),
  );
}

$('menu').addEventListener('change', () => chrome.storage.local.set({ menu: $('menu').checked }));

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const server = serverAddress($('server').value);
    const { protocol, hostname } = new URL(server);
    const origin = `${protocol}//${hostname}/*`;
    // Ask for access to your server only. Must be the first await after the click.
    if (!await chrome.permissions.request({ origins: [origin] })) throw new Error('The extension needs permission to reach your server.');
    const saved = await chrome.storage.local.get(['server', 'key']);
    // A saved token is only ever reused for the server it was saved with.
    const key = $('key').value.trim() || (saved.server === server ? saved.key : '');
    if (!key) throw new Error('Paste an access token for this server.');
    await request(server, key, '/api/ping');
    await chrome.storage.local.set({ server, key });
    await forgetSites(origin);
    showSaved(server);
    say(`Connected to ${new URL(server).host}`, true);
  } catch (err) {
    say(err.message, false);
  }
});

$('disconnect').addEventListener('click', async () => {
  await chrome.storage.local.remove('key');
  await forgetSites();
  showSaved('');
  say('Disconnected. Revoke the token in Shelf under Settings › Access tokens too.', false);
});
