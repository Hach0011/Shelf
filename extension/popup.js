import { save, savePage, canSave } from './api.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const el of document.querySelectorAll('.body')) el.hidden = el.id !== id; };
const fill = (selector, text) => document.querySelectorAll(selector).forEach((el) => { el.textContent = text; });
const host = (url) => new URL(url).hostname.replace(/^www\./, '');
const ago = (iso) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

for (const id of ['options', 'settings', 'connect']) $(id).addEventListener('click', () => chrome.runtime.openOptionsPage());

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let first; // Adding a tag saves again, but the popup keeps saying what the first save found.

function showSaved(item) {
  first ??= item.before;
  item = { ...item, before: first };
  fill('[data-title]', item.title || tab.title);
  $('saved-status').classList.toggle('good', !item.before);
  $('saved-status').lastElementChild.textContent = item.before ? 'Already on your shelf'
    : item.state === 'error' ? `Link saved. ${item.error}` : 'Saved to your reading list';
  const tags = item.tags ? item.tags.split(',').filter(Boolean) : [];
  const words = item.words > 0 ? `${Math.max(1, Math.round(item.words / 230))} min read` : '';
  $('meta').textContent = item.before
    ? [`Saved ${ago(item.created_at)}`, tags.join(', ')].filter(Boolean).join(' · ')
    : [item.site || host(tab.url), words].filter(Boolean).join(' · ');
  $('bar').hidden = !(item.before && item.progress > 0);
  $('progress').value = item.progress;
  $('read').textContent = `${item.progress}% read`;
  $('tags').hidden = !tags.length;
  $('tags').replaceChildren(...tags.map((t) => Object.assign(document.createElement('span'), { className: 'tag', textContent: t })));
  $('favourite').setAttribute('aria-pressed', String(Boolean(item.favourite)));
  // ponytail: a token can only save, so a favourite or tag can't be undone from here; that's done in Shelf.
  $('favourite').disabled = Boolean(item.favourite);
  $('open').href = item.link;
  $('open').textContent = item.before && item.progress > 0 ? 'Continue reading' : 'Read in Shelf';
  show('saved');
}

function showError(server, err) {
  $('fail-title').textContent = `Couldn't save to ${host(server)}`;
  $('fail-text').textContent = err.message;
  show('failed');
}

async function run() {
  if (!canSave(tab.url)) return show('cant');
  const { server, key } = await chrome.storage.local.get(['server', 'key']);
  if (!server || !key) return show('setup');
  fill('[data-title]', tab.title);
  fill('[data-site]', host(tab.url));
  show('saving');
  await savePage(tab).then(showSaved, (err) => showError(server, err));
}

// Saving the same address again adds tags or a favourite to it.
async function add(extra) {
  const { server } = await chrome.storage.local.get('server');
  await save({ url: tab.url, ...extra }).then(showSaved, (err) => showError(server, err));
}

$('retry').addEventListener('click', run);
$('tag-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tag = $('tag').value.replace(/,$/, '').trim();
  $('tag').value = '';
  if (tag) await add({ tags: tag });
  $('tag').focus();
});
$('tag').addEventListener('input', () => { if ($('tag').value.endsWith(',')) $('tag-form').requestSubmit(); });
$('favourite').addEventListener('click', () => add({ favourite: true }));

run();
