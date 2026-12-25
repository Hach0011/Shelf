// Server-rendered pages. The html`` tag escapes every value unless it is already html.
// No style="" attributes anywhere: the content security policy blocks them.
import { readFileSync } from 'node:fs';
import { PASSAGES } from './reading.js';

// In the script and stylesheet addresses, so browsers fetch new ones after an update instead of using their cached copy.
const { version: VERSION } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

class Html {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (v) => {
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(escape).join('');
  if (v === null || v === undefined || v === false) return '';
  return String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);
};
export const html = (strings, ...values) =>
  new Html(strings.reduce((out, part, i) => out + escape(values[i - 1]) + part));

const ICONS = {
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  marker: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  speech: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const icon = (name) => new Html(
  `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`,
);
const LOGO = new Html('<svg class="logo" viewBox="0 0 28 28" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="#2F5BD3"/><path d="M9 8h10v13l-5-3.5L9 21z" fill="#FFFFFF"/></svg>');

const layout = (title, body, { refresh, className = '' } = {}) => String(html`<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#2F5BD3">
<title>${title}</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/static/icon-192.png">
<link rel="apple-touch-icon" href="/static/icon-192.png">
<link rel="stylesheet" href="/static/style.css?v=${VERSION}">
<script src="/static/app.js?v=${VERSION}"></script>
</head>
<body class="${className}" ${refresh && 'data-refresh'}>${body}</body>
</html>`);

const tagColour = (tag) => `c${[...tag].reduce((n, c) => n + c.charCodeAt(0), 0) % 4}`;
const tagChips = (tags) => tags.split(',').filter(Boolean)
  .map((t) => html`<a class="tag" href="/?view=all&tag=${encodeURIComponent(t)}">${t}</a> `);
const minutes = (words, wpm) => Math.max(1, Math.ceil(words / wpm));
const duration = (mins) => (mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`);
const readTime = (item, wpm) => (item.kind === 'video' ? 'video' : item.words > 0 ? `${minutes(item.words, wpm)} min read` : 'link');
const day = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
function ago(iso) {
  const mins = Math.floor((Date.now() - new Date(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  const days = Math.floor(mins / 1440);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return days < 14 ? 'last week' : day(iso);
}
const big = (n) => (n > 999 ? '1k+' : n);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const sidebar = ({ active, tag, counts, tags, host, version, certDays, admin }) => {
  const link = (key, href, name, label, total) => html`
    <a href="${href}" class="${key === active && 'on'}">${icon(name)}<span class="grow">${label}</span>${
      total !== undefined && html`<small>${big(total)}</small>`}</a>`;
  return html`
  <nav class="side" aria-label="Main">
    <a class="brand" href="/">${LOGO}<span>Shelf</span></a>
    ${link('unread', '/', 'inbox', 'Reading list', counts.unread)}
    ${link('favourites', '/?view=favourites', 'star', 'Favourites', counts.favourites)}
    ${link('archive', '/?view=archive', 'archive', 'Archive', counts.archived)}
    ${link('highlights', '/highlights', 'marker', 'Highlights', counts.highlights)}
    ${tags.length > 0 && html`<h2>Tags</h2>
    <div class="tagbar">${tags.map((t) => html`
      <a href="/?view=all&tag=${encodeURIComponent(t)}" class="${t === tag && 'on'}"><span class="dot ${tagColour(t)}"></span>${t}</a>`)}
    </div>`}
    <div class="grow spacer"></div>
    ${admin && link('admin', '/admin', 'shield', 'Admin')}
    ${link('settings', '/settings', 'gear', 'Settings')}
    ${certDays !== null && certDays <= 30 && html`<p class="warn"><a href="/admin#https">${
      certDays < 0 ? 'The HTTPS certificate has expired.' : `The HTTPS certificate expires in ${certDays} days.`}</a></p>`}
    <p class="host">${host} · v${version}</p>
  </nav>`;
};

const tabbar = (active) => {
  const on = { archive: 'archive', highlights: 'highlights', settings: 'settings', admin: 'settings' }[active] ?? 'list';
  const tab = (key, href, name, label) => html`
    <a href="${href}" ${key === on && new Html('aria-current="page"')}>${icon(name)}<span>${label}</span></a>`;
  return html`<nav class="tabbar" aria-label="Main">${tab('list', '/', 'inbox', 'Reading list')}${tab('archive', '/?view=archive', 'archive', 'Archive')}${
    tab('highlights', '/highlights', 'marker', 'Highlights')}${tab('settings', '/settings', 'gear', 'Settings')}</nav>`;
};

const shell = (side, title, main, options) => layout(`${title} · Shelf`, html`
<div class="shell">${sidebar(side)}<main class="page">${side.update && html`
  <p class="banner">${icon('download')}<span>Shelf ${side.update} is available. <a href="/update">See what's new</a></span></p>`}${main}</main>${tabbar(side.active)}</div>`, options);

const card = (title, body) => layout(`${title} · Shelf`, html`
<main class="card-page"><div class="card">${LOGO}<h1>${title}</h1>${body}</div></main>`);

export const loginPage = (failed, next, name = '') => card('Sign in to Shelf', html`
  ${failed && html`<p class="error">Wrong username or password.</p>`}
  <form method="post" action="/login" class="stack">
    <input type="hidden" name="next" value="${next}">
    <label for="name">Username</label>
    <input id="name" name="name" value="${name}" autocomplete="username" autocapitalize="none" spellcheck="false" required ${!name && 'autofocus'}>
    <label for="password">Password</label>
    <input type="password" id="password" name="password" autocomplete="current-password" required ${name && 'autofocus'}>
    <button class="primary">Sign in</button>
  </form>`);

// The fields for a new account, used by first-time setup and by invite links.
const accountFields = html`
    <label for="name">Username</label>
    <input id="name" name="name" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="2" maxlength="40"
      pattern="[A-Za-z0-9_.\\-]+" required>
    <small class="hint">Letters, numbers, dots, dashes or underscores.</small>
    <label for="password">Password</label>
    <input type="password" id="password" name="password" autocomplete="new-password" minlength="8" maxlength="200" required>
    <label for="confirm">Password again</label>
    <input type="password" id="confirm" name="confirm" autocomplete="new-password" minlength="8" maxlength="200" required>
    <label for="key">Your Claude API key (optional)</label>
    <input type="password" id="key" name="key" autocomplete="off" placeholder="sk-ant-…">
    <small class="hint">Turns on summaries and video details, billed to you. Create one in the Claude Console at
      platform.claude.com, now or later in Settings.</small>`;

export const setupPage = (error = '', needsCode = false) => card('Set up Shelf', html`
  <p>Create the admin account. You can invite other people afterwards in Settings.</p>
  ${error && html`<p class="error">${error}</p>`}
  <form method="post" action="/setup" class="stack">
    ${needsCode && html`<label for="code">Setup code</label>
    <input id="code" name="code" autocomplete="off" required>
    <small class="hint">The SETUP_CODE line in your .env file.</small>`}
    ${accountFields}
    <button class="primary">Finish setup</button>
  </form>`);

export const joinPage = (error = '') => card('Join Shelf', html`
  <p>You've been invited to Shelf. You get your own reading list, which nobody else can see.</p>
  ${error && html`<p class="error">${error}</p>`}
  <form method="post" class="stack">
    ${accountFields}
    <button class="primary">Create account</button>
  </form>`);

export const resetPage = (name, error = '') => card('Choose a new password', html`
  <p>This sets a new password for <b>${name}</b> and signs that account out everywhere else.</p>
  ${error && html`<p class="error">${error}</p>`}
  <form method="post" class="stack">
    <input type="hidden" name="name" value="${name}" autocomplete="username">
    <label for="password">New password</label>
    <input type="password" id="password" name="password" autocomplete="new-password" minlength="8" maxlength="200" required>
    <label for="confirm">New password again</label>
    <input type="password" id="confirm" name="confirm" autocomplete="new-password" minlength="8" maxlength="200" required>
    <button class="primary">Set password and sign in</button>
  </form>`);

export const messagePage = (title, message, back = '/') => card(title, html`
  <p class="error">${message}</p><p><a href="${back}">Go back</a></p>`);

export const readingTestPage = ({ side, passage, result }) => shell(side, 'Reading speed', html`
  <div class="column">
    <div><h1>Reading speed test</h1><p class="sub">Read one short passage at your usual pace, then answer three questions about it.</p></div>
    ${result ? html`
    ${result.problem ? html`<p class="error">${result.problem}</p>`
      : html`<p class="badge">You read at ${result.wpm} words per minute, with ${result.correct} of 3 right. Reading times now use this.</p>`}
    <p class="buttons"><a class="btn" href="/reading-test">Try again</a> <a class="btn primary" href="/settings#reading">Back to Settings</a></p>`
    : html`
    <form class="readtest" method="post" action="/reading-test" data-readtest>
      <input type="hidden" name="passage" value="${passage}">
      <input type="hidden" name="seconds">
      <div data-step="start"><p>The timer starts when the passage appears.</p><button type="button" class="primary" data-next="read">Start reading</button></div>
      <div data-step="read" hidden>
        <h2>${PASSAGES[passage].title}</h2>
        <div class="passage">${PASSAGES[passage].text.map((p) => html`<p>${p}</p>`)}</div>
        <button type="button" class="primary" data-next="ask">I've finished</button>
      </div>
      <div data-step="ask" hidden>
        ${PASSAGES[passage].questions.map((q, i) => html`
        <fieldset><legend>${q.ask}</legend>${q.options.map((o, n) => html`
          <label class="check"><input type="radio" name="q${i}" value="${n}" required> ${o}</label>`)}</fieldset>`)}
        <button class="primary">See my speed</button>
      </div>
    </form>`}
  </div>`);

export const savePage = (url, allTags) => layout('Save a link · Shelf', html`
<div class="ghost" aria-hidden="true"><div></div><div><i></i><i></i><i></i><i></i><i></i></div></div>
<main class="backdrop">
  <form class="dialog" method="post" action="/add">
    <header><h1>Save a link</h1><a class="iconbtn" href="/" aria-label="Close">${icon('close')}</a></header>
    <div class="body">
      <label class="field">URL<input type="url" name="url" value="${url}" inputmode="url" autocapitalize="none" autocorrect="off" required ${!url && 'autofocus'}></label>
      <label class="field">Tags<input id="tags" name="tags" placeholder="Add tags, separated by commas"></label>
      ${allTags.length > 0 && html`<p class="suggest">Suggested: ${allTags.map((t) => html`
        <button type="button" class="chip" data-tag="${t}">+ ${t}</button>`)}</p>`}
      <label class="check"><input type="checkbox" name="favourite" value="1"> Add to Favourites</label>
    </div>
    <footer>
      <small>Also: <a href="/settings#saving">browser extension or bookmarklet</a></small>
      <span class="buttons"><a class="btn" href="/">Cancel</a><button class="primary" data-busy="Saving…">Save to reading list</button></span>
    </footer>
  </form>
</main>`);

const bulkButton = (value, label, attrs = '') => html`
  <button form="bulk" name="do" value="${value}" ${new Html(attrs)}>${label}</button>`;

const entry = (item, summaries, wpm) => html`
  <li class="item">
    <input type="checkbox" form="bulk" name="sel-${item.id}" aria-label="Select ${item.title}">
    <a class="tile" href="/items/${item.id}" tabindex="-1" aria-hidden="true">${
      item.thumb === 1 ? html`<img src="/thumb/${item.id}" alt="" loading="lazy">`
        : (item.site || item.title).slice(0, 1).toUpperCase()}</a>
    <div class="entry">
      <a class="title" href="/items/${item.id}">${item.title}</a>
      <p class="excerpt">${item.excerpt.slice(0, 280)}</p>
      <p class="meta">
        <span>${item.site}</span>
        <span class="time">· ${readTime(item, wpm)}</span>
        <span class="saved">· Saved ${ago(item.created_at)}</span>
        ${item.kind === 'article' && item.summary && html`<span>· summarised</span>`}
        ${tagChips(item.tags)}
      </p>
      ${item.progress > 0 && item.progress < 100 && html`
        <p class="meta"><progress max="100" value="${item.progress}"></progress> ${item.progress}% read</p>`}
      ${item.state === 'processing' && html`<p class="badge">Working on it…</p>`}
      ${item.state === 'error' && html`<p class="error">${item.error}</p>`}
      ${summaries.get(item.id) === '' && html`<p class="badge">Summarising…</p>`}
      ${summaries.get(item.id) && html`<p class="error">Summary failed: ${summaries.get(item.id)}</p>`}
    </div>
    <div class="quick">
      ${(item.status === 'archived' || item.progress > 0) && bulkButton(`unarchive:${item.id}`, icon('inbox'), 'class="iconbtn" title="Mark as unread" aria-label="Mark as unread"')}
      ${bulkButton(`favourite:${item.id}`, icon('star'), `class="iconbtn${item.favourite ? ' fav' : ''}" title="Favourite" aria-label="Favourite" aria-pressed="${item.favourite ? 'true' : 'false'}"`)}
      ${item.status !== 'archived' && bulkButton(`archive:${item.id}`, icon('archive'), 'class="iconbtn" title="Archive" aria-label="Archive"')}
      ${bulkButton(`delete:${item.id}`, icon('trash'), 'class="iconbtn" title="Delete" aria-label="Delete" data-confirm="Delete this item for good?"')}
    </div>
    <details class="pop more">
      <summary class="iconbtn" aria-label="More actions">${icon('more')}</summary>
      <div class="sheet">
        <div class="sheet-head"><b>${item.title}</b><button type="button" class="iconbtn" data-close aria-label="Close">${icon('close')}</button></div>
        ${bulkButton(`favourite:${item.id}`, html`${icon('star')} ${item.favourite ? 'Remove from favourites' : 'Favourite'}`)}
        ${(item.status === 'archived' || item.progress > 0) && bulkButton(`unarchive:${item.id}`, html`${icon('inbox')} Mark as unread`)}
        ${item.status !== 'archived' && bulkButton(`archive:${item.id}`, html`${icon('archive')} Archive`)}
        ${bulkButton(`delete:${item.id}`, html`${icon('trash')} Delete`, 'class="danger" data-confirm="Delete this item for good?"')}
      </div>
    </details>
  </li>`;

const EMPTY = {
  unread: 'Nothing to read. Save a link with the button above or the browser extension.',
  archive: 'Finished articles end up here.',
  favourites: 'Star an article to keep it here.',
};
const TABS = { unread: 'Unread', progress: 'In progress', favourites: 'Favourites', all: 'All' };
const SORTS = { new: 'Newest first', old: 'Oldest first', short: 'Shortest read' };

export const listPage = ({ side, items, view, q, tag, sort, summaries, back }) => {
  const title = q ? 'Search' : tag ? `Tagged ${tag}`
    : { favourites: 'Favourites', archive: 'Archive' }[view] ?? 'Reading list';
  const words = items.reduce((n, i) => n + i.words, 0);
  const subtitle = view === 'unread' && !q && !tag
    ? `${items.length} unread${words ? ` · about ${duration(minutes(words, side.wpm))} of reading` : ''}`
    : count(items.length, 'item');
  return shell(side, title, html`
  <div class="column">
    <div class="topline">
      <form class="search" method="get" action="/" role="search">
        <input type="hidden" name="view" value="all">
        ${icon('search')}
        <input type="search" id="search" name="q" value="${q}" placeholder="Search titles, full text and highlights" aria-label="Search saved articles">
        <kbd>/</kbd>
      </form>
      <a class="btn primary" href="/save">${icon('plus')} Save a link</a>
    </div>
    <div class="heading">
      <div><h1>${title}</h1><p class="sub">${subtitle}</p></div>
      <form method="get" action="/" class="sort">
        <input type="hidden" name="view" value="${view}">
        ${q && html`<input type="hidden" name="q" value="${q}">`}
        ${tag && html`<input type="hidden" name="tag" value="${tag}">`}
        <label>Sort <select name="sort" data-submit>${Object.entries(SORTS).map(([key, label]) => html`
          <option value="${key}" ${key === sort && 'selected'}>${label}</option>`)}
        </select></label>
        <noscript><button>Go</button></noscript>
      </form>
    </div>
    ${!q && !tag && view !== 'archive' && html`<nav class="tabs" aria-label="Filter">${Object.entries(TABS).map(([key, label]) => html`
      <a href="/?view=${key}" class="${key === view && 'on'}">${label}</a>`)}${side.tags.map((t) => html`
      <a class="phone" href="/?view=all&tag=${encodeURIComponent(t)}">${t}</a>`)}
    </nav>`}
    ${items.length === 0 && html`<p class="empty">${(!q && !tag && EMPTY[view]) || 'Nothing here.'}</p>`}
    ${items.length > 0 && html`
    <form id="bulk" method="post" action="/bulk"><input type="hidden" name="back" value="${back}"></form>
    <div class="bulk">
      <label><input type="checkbox" data-all> Select all</label>
      ${bulkButton('archive', 'Archive')}
      ${bulkButton('unarchive', 'Mark as unread')}
      ${bulkButton('summarise', 'Summarise', 'data-busy="Starting…" data-confirm="Summarise the ticked items with Claude? Each one is billed to your API account. Videos are analysed."')}
      ${bulkButton('delete', 'Delete', 'data-confirm="Delete the ticked items for good?"')}
    </div>`}
    <ul class="items">${items.map((item) => entry(item, summaries, side.wpm))}
    </ul>
  </div>`, { refresh: items.some((i) => i.state === 'processing' || summaries.get(i.id) === '') });
};

// Only ever link to http(s), whatever the model or the video said.
function safeHref(value) {
  const text = value.trim();
  if (!text) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

const videoDetails = (item) => {
  const d = JSON.parse(item.details || 'null');
  if (!d) return '';
  return html`
  <section class="ai">
    <h2>What this video is about</h2>
    <p class="pre">${item.summary}</p>
    <ul>${d.key_points.map((p) => html`<li>${p}</li>`)}</ul>
    <h2>Links and mentions</h2>
    ${d.links.length === 0 && html`<p>None found.</p>`}
    <ul>${d.links.map((l) => {
      const href = safeHref(l.url);
      return html`<li>${href
        ? html`<a href="${href}" target="_blank" rel="noopener noreferrer">${l.label}</a> <small>${href}</small>`
        : l.label} <small>(${l.source})</small></li>`;
    })}</ul>
    ${d.note && html`<p class="sub">${d.note}</p>`}
    ${d.caption && html`<details><summary>Caption</summary><p class="pre">${d.caption}</p></details>`}
    ${d.transcript && html`<details><summary>Transcript</summary><p class="pre">${d.transcript}</p></details>`}
  </section>`;
};

const action = (item, name, label, { busy, cls, confirm, stay, hint } = {}) => html`
  <form method="post" action="/items/${item.id}/${name}">
    ${stay && html`<input type="hidden" name="stay" value="1">`}
    <button class="${cls}" ${busy && html`data-busy="${busy}"`} ${confirm && html`data-confirm="${confirm}"`} ${
      hint && html`title="${hint}" aria-label="${hint}"`}>${label}</button>
  </form>`;

const tagForm = (item, allTags) => {
  const mine = item.tags.split(',').filter(Boolean);
  // "Save tags" comes first so that pressing Enter saves instead of adding a suggestion.
  return html`
  <form method="post" action="/items/${item.id}/tags" class="stack">
    <input name="tags" value="${mine.join(', ')}" placeholder="Tags, comma separated" aria-label="Tags">
    <button class="primary">Save tags</button>
    <p class="suggest">${allTags.filter((t) => !mine.includes(t)).map((t) => html`<button class="chip" name="add" value="${t}">+ ${t}</button>`)}</p>
  </form>`;
};

const noteCard = (label, note, when) => html`
  <div class="notecard"><span>${label}</span><p class="pre">${note}</p>${when && html`<small>${ago(when)}</small>`}</div>`;

const textSettings = () => html`
  <details class="pop">
    <summary class="iconbtn aa" aria-label="Text settings" title="Text settings">Aa</summary>
    <div class="panel">
      <b>Typeface</b>
      <div class="pair">
        <button type="button" class="serif" data-pref="font" data-value="serif">Serif</button>
        <button type="button" data-pref="font" data-value="sans">Sans</button>
      </div>
      <label class="field">Text size<input type="range" min="15" max="26" data-pref="size" data-default="19"></label>
      <label class="field">Line width<input type="range" min="520" max="840" step="20" data-pref="width" data-default="680"></label>
      <label class="check spread">Hide images<input type="checkbox" data-pref="noimages"></label>
      <label class="check spread">Theme<select data-pref="theme">
        <option value="">Automatic</option><option value="light">Light</option><option value="sepia">Sepia</option><option value="dark">Dark</option>
      </select></label>
      <button type="button" data-do="focus">Focus mode (F)</button>
    </div>
  </details>`;

export const readerPage = ({ item, allTags, highlights, next, wpm }) => {
  const mins = minutes(item.words, wpm);
  const archived = item.status === 'archived';
  const video = item.kind === 'video';
  return layout(`${item.title} · Shelf`, html`
<header class="readbar chrome">
  <a class="back" href="/">${icon('back')} Reading list</a>
  <div class="place">${item.words > 0 && html`
    <progress id="read" max="100" value="${item.progress}" aria-label="Reading progress"></progress>
    <span id="left" data-minutes="${mins}">${item.progress}% · ${Math.ceil(mins * (1 - item.progress / 100))} min left</span>`}
  </div>
  <div class="tools">
    ${textSettings()}
    ${action(item, 'favourite', icon('star'), { cls: `iconbtn${item.favourite ? ' fav' : ''}`, hint: item.favourite ? 'Remove from favourites' : 'Favourite' })}
    <details class="pop">
      <summary class="iconbtn" aria-label="Add tags" title="Add tags">${icon('tag')}</summary>
      <div class="panel">${tagForm(item, allTags)}</div>
    </details>
    <a class="iconbtn" href="${item.url}" target="_blank" rel="noopener noreferrer" aria-label="Open original" title="Open original">${icon('external')}</a>
    ${archived ? action(item, 'unread', html`${icon('inbox')} Mark as unread`) : html`${item.progress > 0
      && action(item, 'unread', icon('inbox'), { cls: 'iconbtn', hint: 'Mark as unread' })}${action(item, 'archive', html`${icon('check')} Mark as read`, { stay: true })}`}
  </div>
</header>
<button type="button" class="exit-focus" data-do="focus" aria-label="Leave focus mode">✕</button>
<main class="columns">
  <article data-id="${item.id}" data-progress="${item.progress}">
    <p class="meta">
      <b>${item.site}</b>
      <span class="time">· ${readTime(item, wpm)}</span>
      <span>· Saved ${ago(item.created_at)}</span>
      ${tagChips(item.tags)}
    </p>
    <h1>${item.title}</h1>
    <p class="byline">${item.byline && `By ${item.byline}`}</p>
    ${item.state === 'processing' && html`<p class="badge">Working on it. This page refreshes by itself.</p>`}
    ${item.state === 'error' && html`<p class="error">${item.error}</p>`}
    ${video ? videoDetails(item) : item.summary && html`
      <section class="ai chrome"><h2>Summary</h2><p class="pre">${item.summary}</p></section>`}
    ${!video && item.content && html`<div class="chrome">${action(item, 'summarise',
      item.summary ? 'Summarise again' : 'Summarise with Claude', { busy: 'Summarising…', cls: 'small' })}</div>`}
    <div class="content">${new Html(item.content)}${
      !item.content && !item.details && html`<p class="pre">${item.excerpt}</p>`}</div>
    <footer class="chrome">
      <span class="sub">${archived ? 'This is in your archive.' : 'Finished? Move it out of your reading list.'}</span>
      <div class="buttons">
        ${item.state !== 'processing' && (video || item.state === 'error' || !item.content) && action(item, 'retry',
          !video ? 'Fetch article' : item.details ? 'Analyse again' : 'Analyse with Claude', { busy: 'Working…' })}
        ${action(item, 'delete', 'Delete', { cls: 'danger', confirm: 'Delete this item for good?' })}
        ${next && html`<a class="btn" href="/items/${next}">Next in list</a>`}
        ${archived ? action(item, 'unread', 'Mark as unread and go back', { cls: 'primary' }) : action(item, 'archive', 'Archive and go back', { cls: 'primary' })}
      </div>
    </footer>
  </article>
  <aside class="chrome" aria-label="Notes">
    ${item.note && noteCard('Your note', item.note)}
    ${highlights.filter((h) => h.note).map((h) => noteCard('Note on a highlight', h.note, h.created_at))}
  </aside>
</main>
<ul id="marks" hidden>${highlights.map((h) => html`<li data-quote="${h.quote}" data-note="${h.note}" data-pos="${h.pos}"></li>`)}</ul>
<div id="selbar" class="selbar" role="toolbar" aria-label="Selection" hidden>
  <button type="button" data-hl="highlight"><i></i> Highlight</button>
  <button type="button" data-hl="note">Add note</button>
  <button type="button" data-hl="copy">Copy quote</button>
</div>`, { refresh: item.state === 'processing', className: 'reading' });
};

export const highlightsPage = ({ side, rows, q, notesOnly, totals }) => {
  const groups = [...Map.groupBy(rows, (r) => r.item_id).values()];
  return shell(side, 'Highlights & notes', html`
  <div class="column narrower">
    <div class="heading">
      <div><h1>Highlights &amp; notes</h1>
        <p class="sub">${count(totals.highlights, 'highlight')} and ${count(totals.notes, 'note')} across ${count(totals.articles, 'article')}</p></div>
      <a class="btn" href="/highlights.md">${icon('download')} Export as Markdown</a>
    </div>
    <form class="topline" method="get" action="/highlights" role="search">
      <div class="search">${icon('search')}<input type="search" id="search" name="q" value="${q}" placeholder="Search highlights and notes" aria-label="Search highlights"></div>
      <label class="sort">Show <select name="notes" data-submit>
        <option value="">All highlights</option><option value="1" ${notesOnly && 'selected'}>With notes only</option>
      </select></label>
    </form>
    ${groups.length === 0 && html`<p class="empty">${totals.highlights ? 'Nothing matches.' : 'Select some text in an article to highlight it.'}</p>`}
    ${groups.map((list) => html`
    <section class="group">
      <header><a href="/items/${list[0].item_id}">${list[0].title}</a><span>${list[0].site} · ${count(list.length, 'highlight')}</span></header>
      ${list.map((h) => html`
      <div class="quote">
        <div class="entry">
          <p><mark>${h.quote}</mark></p>
          ${h.note && html`<div class="note">${icon('speech')}<span class="pre">${h.note}</span></div>`}
          <small>${ago(h.created_at)}</small>
        </div>
        <div class="quick">
          <button type="button" class="iconbtn" data-copy="${h.quote}" aria-label="Copy quote" title="Copy quote">${icon('copy')}</button>
          <details class="pop">
            <summary class="iconbtn" aria-label="Edit note" title="Edit note">${icon('pencil')}</summary>
            <form class="panel stack" method="post" action="/highlights/${h.id}/note">
              <textarea name="note" rows="4" aria-label="Note">${h.note}</textarea>
              <button class="primary">Save note</button>
            </form>
          </details>
          <form method="post" action="/highlights/${h.id}/delete">
            <button class="iconbtn" aria-label="Delete highlight" title="Delete highlight" data-confirm="Delete this highlight?">${icon('trash')}</button>
          </form>
        </div>
      </div>`)}
    </section>`)}
  </div>`);
};

const row = (title, text, controls) => html`
  <div class="setting"><div><b>${title}</b><p>${text}</p></div><div class="buttons">${controls}</div></div>`;
const initial = (name) => name.slice(0, 1).toUpperCase();
// A section of Settings or Admin: a heading, an optional line under it, then a bordered group of rows.
const group = (id, title, sub, body, extra = '') => html`
    <section id="${id}" aria-labelledby="h-${id}">
      <div class="head"><div><h2 id="h-${id}">${title}</h2>${sub && html`<p class="sub">${sub}</p>`}</div>${extra}</div>
      <div class="group">${body}</div>
    </section>`;

const SECTIONS = { account: 'Account', saving: 'Saving links', tokens: 'Access tokens', reading: 'Reading', import: 'Import & export' };

export const settingsPage = ({ side, origin, result, token, tokens, account }) => shell(side, 'Settings', html`
  <div class="column wide">
    <div><h1>Settings</h1><p class="sub">Your account and how you use Shelf.${account.admin
      && html` Server settings are in <a href="/admin">Admin</a>.`}</p></div>
    <div class="split">
      <nav class="sections" aria-label="Settings sections">${Object.entries(SECTIONS).map(([id, label]) => html`<a href="#${id}">${label}</a>`)}${account.admin && html`<a class="phone" href="/admin">Admin</a>`}</nav>
      <div class="stack-lg">
    ${group('account', 'Account', '', html`
      ${(account.notice || account.error) && html`<p class="${account.error ? 'error' : 'badge'} note-row">${account.error || account.notice}</p>`}
      <div class="setting">
        <span class="avatar" aria-hidden="true">${initial(account.name)}</span>
        <div><b>${account.name}</b>${account.admin && html` <span class="chip">Admin</span>`}<p>Signed in on this browser</p></div>
        <div class="buttons"><form method="post" action="/logout"><button class="danger">Sign out</button></form></div>
      </div>
      <form class="setting col" method="post" action="/password">
        <div><b>Password</b><p>Changing it signs out your other browsers.</p></div>
        <div class="fields">
          <label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
          <label>New password<input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="200" required></label>
          <label>New password again<input type="password" name="confirm" autocomplete="new-password" minlength="8" maxlength="200" required></label>
        </div>
        <div><button>Change password</button></div>
      </form>
      <form class="setting col" method="post" action="/apikey">
        <div><b>Claude API key</b><p>${account.keyFrom === 'app' ? `Saved here, ending in ${account.keyEnd}. Your summaries are billed to it.${account.admin ? ' To let other people use it, go to Admin › Users.' : ''}`
          : account.keyFrom === 'env' ? `Using the server key from the .env file, ending in ${account.keyEnd}. A key saved here is used instead.`
          : account.keyFrom === 'shared' ? 'The admin shares their key with you, so summaries and video details work. A key saved here is used instead.'
            : 'Not set, so summaries and video details are off. Create a key in the Claude Console at platform.claude.com.'}</p></div>
        <div class="inline">
          <input type="password" name="key" autocomplete="off" placeholder="sk-ant-…" aria-label="Your Claude API key" required>
          <button>Save key</button>
          ${account.keyFrom === 'app' && html`<button class="danger" form="remove-key">Remove key</button>`}
        </div>
      </form>
      <form id="remove-key" method="post" action="/apikey"><input type="hidden" name="remove" value="1"></form>`)}

    ${group('saving', 'Saving links', 'Ways to send links to this server.', html`
      <div class="setting col">
        <div class="setting bare">
          <div><b>Browser extension</b><p>Save the current tab with one click or Alt+Shift+S. Chrome, Edge, Brave and other Chromium browsers.</p></div>
          <div class="buttons"><a class="btn primary" href="/extension.zip">${icon('download')} Download</a></div>
        </div>
        <details class="steps"><summary>How to install the extension</summary>
          <ol>
            <li>Extract the zip somewhere you'll keep it. The browser runs the extension from that folder.</li>
            <li>Open <code>chrome://extensions</code> (<code>edge://extensions</code> in Edge) and turn on <b>Developer mode</b>.</li>
            <li>Choose <b>Load unpacked</b> and pick the extracted <code>extension</code> folder.</li>
            <li>Open its <b>Options</b>, enter <code>${origin}</code> and an <a href="#tokens">access token</a>, then <b>Save and test</b>.
              ${origin.startsWith('http:') && 'It only connects over HTTPS, so use your https:// address.'}</li>
          </ol>
        </details>
      </div>
      ${row('Bookmarklet', 'Drag this to your bookmarks bar. Works in any browser.',
        html`<a class="bookmarklet" href="javascript:location.href='${origin}/save?url='+encodeURIComponent(location.href)">+ Save to Shelf</a>`)}`)}

    ${group('tokens', 'Access tokens', 'How the extension and phone shortcuts sign in, so they never hold your password. A token can only save links.', html`
      ${token && row('Your new token', "Copy it now. It isn't shown again.",
        html`<code class="token">${token}</code><button type="button" data-copy="${token}">Copy</button>`)}
      ${tokens.map((t) => html`
      <div class="setting">
        ${icon('monitor')}
        <div><b>${t.name}</b><p>Created ${ago(t.created_at)} · ${t.used_at ? `last used ${ago(t.used_at)}` : 'never used'}</p></div>
        <div class="buttons"><form method="post" action="/tokens/${t.id}/delete"><button class="danger" aria-label="Revoke ${t.name}">Revoke</button></form></div>
      </div>`)}
      <form class="setting tinted inline" method="post" action="/tokens#tokens">
        <input name="name" maxlength="60" placeholder="Name it, e.g. Work laptop or iPhone" aria-label="Name for the new token" required>
        <button>Create token</button>
      </form>`)}

    ${group('reading', html`Reading <span class="chip">Saved in this browser</span>`, '', html`
      <div class="setting"><div><b>Reading speed</b><p>${account.wpm} words per minute, saved to your account. Take the test to measure yours.</p></div>
        <div class="buttons">${account.wpm !== 230 && html`<form method="post" action="/reading-test"><button name="reset" value="1">Reset to 230</button></form>`}
          <a class="btn" href="/reading-test">Take the test</a></div></div>
      <label class="setting"><div><b>Theme</b><p>Automatic follows your device's light or dark setting.</p></div>
        <select data-pref="theme">
          <option value="">Automatic</option><option value="light">Light</option><option value="sepia">Sepia</option><option value="dark">Dark</option>
        </select></label>
      <label class="setting"><div><b>Archive when finished</b><p>Move an article to Archive once you scroll to the end.</p></div>
        <input type="checkbox" role="switch" data-pref="autoarchive"></label>
      <label class="setting"><div><b>Show estimated reading time</b><p>Based on ${account.wpm} words per minute.</p></div>
        <input type="checkbox" role="switch" data-pref="readtime" data-default="1"></label>
      <div class="setting" role="group" aria-labelledby="face-label">
        <div><b id="face-label">Default typeface</b></div>
        <div class="seg">
          <button type="button" class="serif" data-pref="font" data-value="serif">Serif</button>
          <button type="button" data-pref="font" data-value="sans">Sans</button>
        </div>
      </div>`)}

    ${group('import', 'Import & export', 'Tags and favourites come across where the export includes them.', html`
      ${result && html`<div class="setting col"><p class="badge">Added ${result.added}. Already saved: ${result.existing}.${
        result.invalid > 0 && ` Skipped ${result.invalid} without a web address.`}</p>
        <p>Article text is being fetched in the background.${result.videos > 0
          && ` The ${result.videos} videos were not analysed: open one and choose Analyse with Claude.`}</p></div>`}
      <form method="post" action="/import" enctype="multipart/form-data" class="setting col">
        <div><b>Import a CSV file</b><p>From Raindrop.io, or another export with a “url” column.</p></div>
        <div class="inline">
          <label class="drop">${icon('file')}<span data-file-name><span class="link">Choose a file</span> or drop it here</span>
            <input type="file" name="file" accept=".csv,text/csv" aria-label="CSV file" required></label>
          <button data-busy="Importing…">Import</button>
        </div>
      </form>
      ${row('Export everything', 'Articles, tags, highlights and notes. Your data stays portable.',
        html`<a class="btn" href="/export.json">JSON</a><a class="btn" href="/export.md">Markdown</a>`)}`)}
      </div>
    </div>
  </div>`);

// The status cards along the top of Admin: a coloured dot, a big value and a line under it.
const stat = (href, state, label, value, note) => html`
    <a class="stat" href="${href}"><span class="label"><span class="state ${state}" aria-hidden="true"></span>${label}</span>
      <b>${value}</b><small>${note}</small></a>`;
const keyUse = (u) => (u.own_key ? 'Uses their own Claude key.' : u.shared_key ? 'Uses your Claude key.' : 'Has no Claude key.');

export const adminPage = ({ side, origin, version, me, owner, invite, reset, hasKey, backups, update, storage, cert, users, invites }) => shell(side, 'Admin', html`
  <div class="column wide admin">
    <div>
      <div class="title"><h1>Admin</h1><span class="chip">Only admins see this page</span></div>
      <p class="sub">Who uses this server, and how it's running. Your own settings are in <a href="/settings">Settings</a>.</p>
    </div>

    <section class="stats" aria-label="Server status">
      ${stat('#storage', '', 'Storage', storage, 'Database and pictures')}
      ${stat('#storage', backups.length && Date.now() - new Date(backups.at(-1).slice(6, 16)) < 2 * 86_400_000 ? '' : 'amber', 'Last backup', backups.length ? day(backups.at(-1).slice(6, 16)).replace(/ \d{4}$/, '') : 'None yet',
        backups.length ? `Daily · ${backups.length} ${backups.length === 1 ? 'copy' : 'copies'} kept` : 'A copy is made each day')}
      ${stat('#https', !cert || cert.days <= 14 ? (cert?.days < 0 ? 'red' : 'amber') : '', 'HTTPS certificate',
        !cert ? 'Not installed' : cert.days < 0 ? 'Expired' : `${count(cert.days, 'day')} left`, cert ? `Expires ${day(cert.expires)}` : 'Plain HTTP only')}
      ${stat('#updates', update.newer ? 'amber' : '', 'Software', `v${version}`,
        !update.repo ? 'Update checks are off' : update.newer ? `${update.release.tag} available` : 'Up to date')}
    </section>

    ${group('users', 'Users', "Everyone has their own reading list, highlights and access tokens. Each person uses their own Claude API key, or yours if you share it with them. They can't see your key, but their summaries are billed to it.", html`
      <table class="users">
        <thead><tr><th scope="col">User</th><th scope="col">Role</th><th scope="col" class="num">Saved</th><th scope="col" class="opt">Joined</th>
          <th scope="col" class="opt">Last active</th><th scope="col"><span class="vh">Actions</span></th></tr></thead>
        <tbody>${users.map((u) => html`
          <tr>
            <th scope="row"><span class="who"><span class="avatar small ${u.admin && 'mine'}" aria-hidden="true">${initial(u.name)}</span><b>${u.name}</b>${
              u.id === me && html`<small>(you)</small>`}</span></th>
            <td><span class="chip ${u.admin && 'accent'}">${u.admin ? 'Admin' : 'Member'}</span></td>
            <td class="num">${u.items}</td>
            <td class="opt">${day(u.created_at)}</td>
            <td class="opt">${u.id === me ? 'Now' : u.seen_at ? ago(u.seen_at).replace(/^./, (c) => c.toUpperCase()) : 'Not yet'}</td>
            <td class="end">${u.id === me ? html`<span class="muted">—</span>` : html`
              <details class="pop"><summary class="btn small" aria-label="Manage ${u.name}">Manage</summary>
                <div class="panel">
                  <p>${keyUse(u)}</p>
                  ${!u.own_key && u.id !== owner && html`<form method="post" action="/users/${u.id}/share"><input type="hidden" name="share" value="${u.shared_key ? '0' : '1'}">
                    <button>${u.shared_key ? 'Stop sharing my key' : 'Share my key'}</button></form>`}
                  <form method="post" action="/users/${u.id}/role"><input type="hidden" name="admin" value="${u.admin ? '0' : '1'}">
                    <button ${!u.admin && new Html(`data-confirm="Make ${u.name.replace(/[^\w.-]/g, '')} an admin? Admins can manage everyone's accounts and install updates on the server."`)}>${u.admin ? 'Make member' : 'Make admin'}</button></form>
                  <form method="post" action="/users/${u.id}/reset"><button>Reset password link</button></form>
                  <form method="post" action="/users/${u.id}/delete"><button class="danger"
                    data-confirm="Remove ${u.name}? Their reading list, highlights and access tokens are deleted for good.">Remove ${u.name}</button></form>
                </div>
              </details>`}</td>
          </tr>`)}
        </tbody>
      </table>`,
      html`<form method="post" action="/invites#users" class="inline">
        ${hasKey && html`<label class="check"><input type="checkbox" name="share" value="1"> Let them use my Claude key</label>`}
        <button class="primary">${icon('plus')} Create invite link</button></form>`)}
    ${reset && html`
    <div class="invites"><div class="invite">
      <div class="inline"><b>Password reset link for ${reset.name}</b><span class="muted">one use · works for 24 hours</span></div>
      <div class="inline"><code class="link">${reset.link}</code><button type="button" data-copy="${reset.link}">Copy link</button></div>
      <small class="muted">Send it to ${reset.name}. Opening it lets them choose a new password and signs them out everywhere else. It's only shown now.</small>
    </div></div>`}
    ${(invite || invites.length > 0) && html`
    <div class="invites">${invites.map((i, n) => html`
      <div class="invite">
        <div class="inline"><b>Pending invite</b><span class="muted">Created ${ago(i.created_at)} · one use · works until ${day(i.expires_at)}${i.share_key ? ' · uses your Claude key' : ''}</span></div>
        <div class="inline">
          ${invite && n === invites.length - 1
            ? html`<code class="link">${invite}</code><button type="button" data-copy="${invite}">Copy link</button>`
            : html`<span class="muted grow">The link was shown once, when it was made. Cancel it and make a new one if it's lost.</span>`}
          <form method="post" action="/invites/${i.id}/delete"><button class="danger" data-confirm="Cancel this invite? The link stops working.">Cancel invite</button></form>
        </div>
        ${invite && n === invites.length - 1 && html`<small class="muted">Send it to the person you're inviting. They choose their own username and password when they open it.</small>`}
      </div>`)}
    </div>`}

    ${group('storage', 'Storage & backups', '', html`
      ${row('Download a backup now', "A single file with everyone's articles, tags, highlights and notes, and their accounts.",
        html`<a class="btn" href="/backup">${icon('download')} Download backup</a>`)}
      ${row('Automatic backups', backups.length
        ? `A copy each day in the data volume's backups folder. ${backups.length} kept, the latest from ${day(backups.at(-1).slice(6, 16))}.`
        : 'None yet. A copy is made each day.', '')}
      ${row('Storage used', `${storage} for the database and pictures.`, '')}`)}

    ${group('https', 'HTTPS', '', row('Certificate', cert
      ? `Expires ${day(cert.expires)}, in ${count(cert.days, 'day')}. Renew it before then.`
      : 'Not installed, so this server only uses plain HTTP.',
      html`<a href="https://github.com/${update.repo || 'Hach0011/Shelf'}#https" target="_blank" rel="noopener noreferrer">How to ${cert ? 'renew' : 'install'} (README)</a>`))}

    ${group('updates', 'Updates', '', html`
      ${update.newer ? html`
      <div class="setting update-ready">
        <div>
          <p class="new">${icon('download')} New version</p>
          <b>Shelf ${update.release.tag} is ready to install</b>
          <p>${update.release.notes.split('\n')[0]}</p>
          <p>You have v${version}. Checked ${ago(update.release.checked)}.</p>
        </div>
        <div class="buttons"><a class="btn primary" href="/update">Install ${update.release.tag}</a></div>
      </div>`
      : html`
      <div class="setting">
        <div><b>v${version} installed</b>${update.repo && html` <span class="chip good">Up to date</span>`}<p>${!update.repo
          ? 'Checking for new releases is off, because GITHUB_REPO in .env is empty.'
          : update.release.checked ? `Checked ${ago(update.release.checked)}. Shelf checks every 6 hours.` : 'Not checked yet.'}</p></div>
        <div class="buttons">${update.repo && html`<form method="post" action="/update/check"><input type="hidden" name="back" value="/admin#updates"><button data-busy="Checking…">Check now</button></form>`}
          <a class="btn" href="/update">Release notes</a></div>
      </div>`}
      <p class="setting facts"><span>Version v${version}</span><span>Base URL ${origin}</span></p>`)}
  </div>`);

// update.sh numbers its steps, as in "Step 2 of 5: Building v1.8.0."
const stepOf = (message) => message.match(/Step (\d) of (\d)/)?.slice(1);

export const updatePage = ({ side, ready, pending, message, log, version, repo, release, newer }) => shell(side, 'Software update', html`
  <div class="column narrow">
    <div><h1>Software update</h1><p class="sub">Running v${version}.${repo && html` Releases come from
      <a href="https://github.com/${repo}/releases" target="_blank" rel="noopener noreferrer">github.com/${repo}</a>.`}</p></div>
    ${pending ? html`
    <div class="progress" data-update>
      ${stepOf(message) ? html`<progress max="${stepOf(message)[1]}" value="${stepOf(message)[0]}"></progress>` : html`<progress></progress>`}
      <p data-message>${message}</p>
      <details><summary>What the server is doing</summary><pre class="log">${log}</pre></details>
      <p class="sub">This page follows the update as it happens. You can leave it: the update carries on.</p>
    </div>` : html`
    ${message && html`<p class="badge">${message}</p>`}
    ${!repo ? html`<p class="error">Checking for new releases is off, because GITHUB_REPO in .env is empty.</p>` : html`
    ${release.error && html`<p class="error">The last check failed: ${release.error}</p>`}
    ${newer ? html`
    <h2>Shelf ${release.tag} is available</h2>
    ${release.notes && html`<p class="pre">${release.notes}</p>`}
    ${ready ? html`
    <form method="post" action="/update"><button class="primary" data-busy="Starting…">Install ${release.tag}</button></form>
    <p class="sub">The server builds it first, backs up your database, and goes back to this version if the new one doesn't start.</p>`
      : html`<p class="error">Updates aren't set up on this server yet. In the app's folder on the server, run
      <code>bash install-updater.sh</code></p>`}`
      : html`<p>You're up to date.</p>`}
    <form method="post" action="/update/check" class="checknow"><input type="hidden" name="back" value="/update">
      <button data-busy="Checking…">Check now</button>
      <small>${release.checked ? `Last checked ${ago(release.checked)}. It checks every 6 hours.` : 'Not checked yet.'}</small></form>`}
    ${message && log && html`<details><summary>Log of the last update</summary><pre class="log">${log}</pre></details>`}`}
    <p><a href="/admin#updates">Back to Admin</a></p>
  </div>`);
