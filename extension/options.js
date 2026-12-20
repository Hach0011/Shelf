import { request, serverAddress } from './api.js';

const $ = (id) => document.getElementById(id);
const say = (text) => { $('status').textContent = text; };

// The saved token is never put back on the page.
function showSaved(saved) {
  $('key').value = '';
  $('key').required = !saved;
  $('key').placeholder = saved ? 'Saved. Paste a new one to replace it.' : '';
}

// Give up access to every site apart from the one in use.
async function forgetSites(keep) {
  const { origins = [] } = await chrome.permissions.getAll();
  const stale = origins.filter((o) => o !== keep);
  if (stale.length) await chrome.permissions.remove({ origins: stale }).catch(() => {});
}

chrome.storage.local.get(['server', 'key']).then(({ server = '', key }) => {
  $('server').value = server;
  showSaved(Boolean(key));
});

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
    showSaved(true);
    say('Connected.');
  } catch (err) {
    say(err.message);
  }
});

$('disconnect').addEventListener('click', async () => {
  await chrome.storage.local.remove('key');
  await forgetSites();
  showSaved(false);
  say('Disconnected. Revoke the token in Shelf under Settings too.');
});
