// Server-rendered pages. The html`` tag escapes every value unless it is already html.
// No style="" attributes anywhere: the content security policy blocks them.
import { readFileSync } from 'node:fs';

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
<meta name="viewport" content="width=device-width, initial-scale=1">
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
const minutes = (words) => Math.max(1, Math.round(words / 230));
const duration = (mins) => (mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`);
const readTime = (item) => (item.kind === 'video' ? 'video' : item.words > 0 ? `${minutes(item.words)} min read` : 'link');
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
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const sidebar = ({ active, tag, counts, tags, host, version, certDays }) => {
  const link = (key, href, name, label, total) => html`
    <a href="${href}" class="${key === active && 'on'}">${icon(name)}<span class="grow">${label}</span>${
      total !== undefined && html`<small>${total}</small>`}</a>`;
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
    ${link('settings', '/settings', 'gear', 'Settings')}
    ${certDays !== null && certDays <= 30 && html`<p class="warn"><a href="/settings#server">${
      certDays < 0 ? 'The HTTPS certificate has expired.' : `The HTTPS certificate expires in ${certDays} days.`}</a></p>`}
    <p class="host">${host} · v${version}</p>
  </nav>`;
};

const shell = (side, title, main, options) => layout(`${title} · Shelf`, html`
<div class="shell">${sidebar(side)}<main class="page">${side.update && html`
  <p class="banner">${icon('download')}<span>Shelf ${side.update} is available. <a href="/update">See what's new</a></span></p>`}${main}</main></div>`, options);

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

export const setupPage = (error = '') => card('Set up Shelf', html`
  <p>Create the admin account. You can invite other people afterwards in Settings.</p>
  ${error && html`<p class="error">${error}</p>`}
  <form method="post" action="/setup" class="stack">
    <label for="code">Setup code</label>
    <input id="code" name="code" autocomplete="off" spellcheck="false" required autofocus>
    <small class="hint">It's in the server's log. In the app's folder, run <code>docker compose logs readlater</code></small>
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

export const messagePage = (title, message, back = '/') => card(title, html`
  <p class="error">${message}</p><p><a href="${back}">Go back</a></p>`);

export const savePage = (url, allTags) => layout('Save a link · Shelf', html`
<div class="ghost" aria-hidden="true"><div></div><div><i></i><i></i><i></i><i></i><i></i></div></div>
<main class="backdrop">
  <form class="dialog" method="post" action="/add">
    <header><h1>Save a link</h1><a class="iconbtn" href="/" aria-label="Close">${icon('close')}</a></header>
    <div class="body">
      <label class="field">URL<input type="url" name="url" value="${url}" required ${!url && 'autofocus'}></label>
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

const entry = (item, summaries) => html`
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
        <span class="time">· ${readTime(item)}</span>
        <span>· Saved ${ago(item.created_at)}</span>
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
      ${bulkButton(`favourite:${item.id}`, icon('star'), `class="iconbtn${item.favourite ? ' fav' : ''}" title="Favourite" aria-label="Favourite" aria-pressed="${item.favourite ? 'true' : 'false'}"`)}
      ${item.status === 'archived'
        ? bulkButton(`unarchive:${item.id}`, icon('inbox'), 'class="iconbtn" title="Move to unread" aria-label="Move to unread"')
        : bulkButton(`archive:${item.id}`, icon('archive'), 'class="iconbtn" title="Archive" aria-label="Archive"')}
      ${bulkButton(`delete:${item.id}`, icon('trash'), 'class="iconbtn" title="Delete" aria-label="Delete" data-confirm="Delete this item for good?"')}
    </div>
  </li>`;

const TABS = { unread: 'Unread', progress: 'In progress', favourites: 'Favourites', all: 'All' };
const SORTS = { new: 'Newest first', old: 'Oldest first', short: 'Shortest read' };

export const listPage = ({ side, items, view, q, tag, sort, summaries, back }) => {
  const title = q ? 'Search' : tag ? `Tagged ${tag}`
    : { favourites: 'Favourites', archive: 'Archive' }[view] ?? 'Reading list';
  const words = items.reduce((n, i) => n + i.words, 0);
  const subtitle = view === 'unread' && !q && !tag
    ? `${items.length} unread${words ? ` · about ${duration(minutes(words))} of reading` : ''}`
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
      <a href="/?view=${key}" class="${key === view && 'on'}">${label}</a>`)}
    </nav>`}
    ${items.length === 0 && html`<p class="empty">Nothing here.</p>`}
    ${items.length > 0 && html`
    <form id="bulk" method="post" action="/bulk"><input type="hidden" name="back" value="${back}"></form>
    <div class="bulk">
      <label><input type="checkbox" data-all> Select all</label>
      ${bulkButton('archive', 'Archive')}
      ${(view === 'archive' || view === 'all') && bulkButton('unarchive', 'Move to unread')}
      ${bulkButton('summarise', 'Summarise', 'data-busy="Starting…" data-confirm="Summarise the ticked items with Claude? Each one is billed to your API account. Videos are analysed."')}
      ${bulkButton('delete', 'Delete', 'data-confirm="Delete the ticked items for good?"')}
    </div>`}
    <ul class="items">${items.map((item) => entry(item, summaries))}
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

export const readerPage = ({ item, allTags, highlights, next }) => {
  const mins = minutes(item.words);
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
    ${action(item, 'archive', html`${icon(archived ? 'inbox' : 'check')} ${archived ? 'Mark as unread' : 'Mark as read'}`, { stay: true })}
  </div>
</header>
<button type="button" class="exit-focus" data-do="focus" aria-label="Leave focus mode">✕</button>
<main class="columns">
  <article data-id="${item.id}" data-progress="${item.progress}">
    <p class="meta">
      <b>${item.site}</b>
      <span class="time">· ${readTime(item)}</span>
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
        ${action(item, 'archive', archived ? 'Move to unread and go back' : 'Archive and go back', { cls: 'primary' })}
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

const SECTIONS = {
  saving: 'Saving', tokens: 'Access tokens', import: 'Import & export', reading: 'Reading', users: 'Users', server: 'Storage & server', account: 'Account',
};
const ADMIN_SECTIONS = ['users', 'server'];

export const settingsPage = ({
  side, origin, result, token, tokens, storage, version, backups, cert, update, account, admin, me, users, invites, invite,
}) => shell(side, 'Settings', html`
  <div class="column narrow">
    <div>
      <h1>Settings</h1>
      <nav class="pills" aria-label="Settings sections">${Object.entries(SECTIONS).filter(([id]) => admin || !ADMIN_SECTIONS.includes(id))
        .map(([id, label]) => html`<a href="#${id}">${label}</a>`)}</nav>
    </div>

    <section id="saving">
      <h2>Saving</h2><p class="sub">Ways to send links to this server.</p>
      ${row('Browser extension', 'Save the current tab with one click or Alt+Shift+S. Chrome, Edge, Brave and other Chromium browsers.',
        html`<a class="btn" href="/extension.zip">${icon('download')} Download</a>`)}
      <details class="steps"><summary>How to install the extension</summary>
        <p>Browsers don't let a website install an extension for you, so it takes a few steps.</p>
        <ol>
          <li>Extract the zip somewhere you'll keep it. The browser runs the extension from that folder.</li>
          <li>Open <code>chrome://extensions</code> (<code>edge://extensions</code> in Edge) and turn on <b>Developer mode</b>.</li>
          <li>Choose <b>Load unpacked</b> and pick the extracted <code>extension</code> folder.</li>
          <li>Open its <b>Options</b>, enter <code>${origin}</code> and an <a href="#tokens">access token</a>, then <b>Connect</b>.
            ${origin.startsWith('http:') && 'It only connects over HTTPS, so use your https:// address.'}</li>
        </ol>
      </details>
      ${row('Bookmarklet', 'Drag this to your bookmarks bar. Works in any browser.',
        html`<a class="bookmarklet" href="javascript:location.href='${origin}/save?url='+encodeURIComponent(location.href)">+ Save to Shelf</a>`)}
    </section>

    <section id="tokens">
      <h2>Access tokens</h2><p class="sub">How the extension and phone shortcuts sign in, so they never hold your password. A token can only save links.</p>
      ${token && row('Your new token', "Copy it now. It isn't shown again.",
        html`<code class="token">${token}</code><button type="button" data-copy="${token}">Copy</button>`)}
      ${tokens.map((t) => row(t.name, `Created ${ago(t.created_at)} · ${t.used_at ? `last used ${ago(t.used_at)}` : 'never used'}`,
        html`<form method="post" action="/tokens/${t.id}/delete"><button class="danger" aria-label="Revoke ${t.name}">Revoke</button></form>`))}
      <form class="setting" method="post" action="/tokens#tokens">
        <div><label for="token-name"><b>New token</b></label><p>Name the browser or phone that will use it.</p></div>
        <div class="buttons"><input id="token-name" name="name" maxlength="60" placeholder="Work laptop" required><button>Create token</button></div>
      </form>
    </section>

    <section id="import">
      <h2>Import &amp; export</h2>
      <p class="sub">Tags and favourites come across where the export includes them.</p>
      ${result && html`<p class="badge">Added ${result.added}. Already saved: ${result.existing}.${
        result.invalid > 0 && ` Skipped ${result.invalid} without a web address.`}</p>
      <p class="sub">Article text is being fetched in the background.${result.videos > 0
        && ` The ${result.videos} videos were not analysed: open one and choose Analyse with Claude.`}</p>`}
      <form method="post" action="/import" enctype="multipart/form-data" class="setting">
        <div><b>Import a CSV file</b><p>From Raindrop.io, or another export with a “url” column.</p>
          <input type="file" name="file" accept=".csv,text/csv" aria-label="CSV file" required></div>
        <div class="buttons"><button data-busy="Importing…">Import</button></div>
      </form>
      ${row('Export everything', 'Articles, tags, highlights and notes. Your data stays portable.',
        html`<a class="btn" href="/export.json">JSON</a><a class="btn" href="/export.md">Markdown</a>`)}
    </section>

    <section id="reading">
      <h2>Reading</h2><p class="sub">Remembered in this browser.</p>
      <label class="setting"><div><b>Archive when finished</b><p>Move an article to Archive once you scroll to the end.</p></div>
        <input type="checkbox" role="switch" data-pref="autoarchive"></label>
      <label class="setting"><div><b>Show estimated reading time</b><p>Based on 230 words per minute.</p></div>
        <input type="checkbox" role="switch" data-pref="readtime" data-default="1"></label>
      <label class="setting"><div><b>Default typeface</b></div>
        <select data-pref="font" data-default="serif"><option value="serif">Serif</option><option value="sans">Sans</option></select></label>
    </section>

    ${admin && html`<section id="users">
      <h2>Users</h2><p class="sub">Everyone has their own reading list, highlights and access tokens. Each person uses their own
        Claude API key, or yours if you share it with them. They can't see your key, but their summaries are billed to it.</p>
      ${invite && row('Invite link', "Send it to the person you're inviting. It works once, for 7 days, and isn't shown again.",
        html`<code class="token">${invite}</code><button type="button" data-copy="${invite}">Copy</button>`)}
      ${users.map((u) => row(`${u.name}${u.admin ? ' (admin)' : ''}`, `Joined ${ago(u.created_at)} · ${u.items} saved${
        u.admin ? '' : u.own_key ? ' · Uses their own key' : u.shared_key ? ' · Uses your key' : ' · No Claude key'}`,
        u.id === me ? '' : html`<form method="post" action="/users/${u.id}/share"><input type="hidden" name="share" value="${u.shared_key ? '0' : '1'}">
          <button aria-label="${u.shared_key ? 'Stop sharing your key with' : 'Share your key with'} ${u.name}">${u.shared_key ? 'Stop sharing key' : 'Share my key'}</button></form>
          <form method="post" action="/users/${u.id}/delete"><button class="danger" aria-label="Remove ${u.name}"
          data-confirm="Remove ${u.name}? Their reading list, highlights and access tokens are deleted for good.">Remove</button></form>`))}
      ${invites.map((i) => row('Invite not used yet', `Created ${ago(i.created_at)}, works until ${day(i.expires_at)}.`,
        html`<form method="post" action="/invites/${i.id}/delete"><button class="danger">Cancel invite</button></form>`))}
      <form class="setting" method="post" action="/invites#users">
        <div><b>Invite someone</b><p>Makes a one-time link where they choose their own username and password.</p></div>
        <div class="buttons"><button>Create invite link</button></div>
      </form>
    </section>

    <section id="server">
      <h2>Storage &amp; server</h2>
      ${row('Storage used', `${storage} for the database and pictures.`, '')}
      ${row('Database backup', "A single file with everyone's articles, tags, highlights and notes, and their accounts.",
        html`<a class="btn" href="/backup">Download backup</a>`)}
      ${row('Automatic backups', backups.length
        ? `A copy each day in the data volume's backups folder. ${backups.length} kept, the latest from ${backups.at(-1).slice(6, 16)}.`
        : 'None yet. A copy is made each day.', '')}
      ${row('HTTPS certificate', cert
        ? `Expires ${day(cert.expires)}, in ${cert.days} days. Renew it before then: see HTTPS in the README.`
        : 'Not installed, so this server only uses plain HTTP. See HTTPS in the README.', '')}
      ${update.newer ? html`
      <div class="setting update-ready">
        <div>
          <p class="new">${icon('download')} New version</p>
          <b>Shelf ${update.release.tag} is ready to install</b>
          <p>${update.release.notes.split('\n')[0]}</p>
          <p>You have v${version}. Checked ${ago(update.release.checked)}.</p>
        </div>
        <div class="buttons">
          <a class="btn primary" href="/update">Install ${update.release.tag}</a>
        </div>
      </div>`
      : row('Software update', update.repo
        ? `v${version} installed. Up to date. ${
          update.release.checked ? `Checked ${ago(update.release.checked)}; it checks every 6 hours.` : 'Not checked yet.'}`
        : 'Checking for new releases is off, because GITHUB_REPO in .env is empty.',
        html`${update.repo && html`<form method="post" action="/update/check"><input type="hidden" name="back" value="/settings#server"><button data-busy="Checking…">Check now</button></form>`}
        <a class="btn" href="/update">Details</a>`)}
      <p class="facts"><span>Version v${version}</span><span>Base URL ${origin}</span></p>
    </section>`}

    <section id="account">
      <h2>Account</h2>
      ${account.notice && html`<p class="badge">${account.notice}</p>`}
      ${account.error && html`<p class="error">${account.error}</p>`}
      <form class="setting" method="post" action="/password">
        <div><b>Password</b><p>Changing it signs out your other browsers.</p></div>
        <div class="buttons">
          <input type="password" name="current" autocomplete="current-password" placeholder="Current password" aria-label="Current password" required>
          <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="200" placeholder="New password" aria-label="New password" required>
          <input type="password" name="confirm" autocomplete="new-password" minlength="8" maxlength="200" placeholder="New password again" aria-label="New password again" required>
          <button>Change password</button>
        </div>
      </form>
      <form class="setting" method="post" action="/apikey">
        <div><b>Your Claude API key</b><p>${account.keyFrom === 'app' ? `Saved here, ending in ${account.keyEnd}. Your summaries are billed to it.`
          : account.keyFrom === 'env' ? `Set in the .env file, ending in ${account.keyEnd}. A key saved here replaces it.`
          : account.keyFrom === 'shared' ? "The admin shares their key with you, so summaries and video details work. A key saved here is used instead."
            : 'Not set, so summaries and video details are off. Create a key in the Claude Console at platform.claude.com.'}</p></div>
        <div class="buttons">
          <input type="password" name="key" autocomplete="off" placeholder="sk-ant-…" aria-label="Claude API key" required>
          <button>Save key</button>
        </div>
      </form>
      ${account.keyFrom === 'app' && row('Remove the key', 'Turns Claude features off, unless the .env file has a key.',
        html`<form method="post" action="/apikey"><input type="hidden" name="remove" value="1"><button class="danger">Remove key</button></form>`)}
      ${row(`Signed in as ${account.name}`, 'Signs this browser out.',
        html`<form method="post" action="/logout"><button class="danger">Sign out</button></form>`)}
    </section>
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
    <p><a href="/settings#server">Back to settings</a></p>
  </div>`);
