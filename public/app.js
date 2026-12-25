// Reading preferences, focus mode, progress, highlights, confirmations, busy buttons and refreshing.
const root = document.documentElement;
const store = localStorage;

function apply() {
  if (store.theme) root.dataset.theme = store.theme;
  else delete root.dataset.theme;
  root.dataset.font = store.font || 'serif';
  root.dataset.noimages = store.noimages || '';
  root.dataset.readtime = store.readtime ?? '1';
  root.style.setProperty('--size', `${store.size || 19}px`);
  root.style.setProperty('--width', `${store.width || 680}px`);
}
apply(); // runs before the page paints

// Makes each control with data-pref show what is stored.
function reflect() {
  for (const control of document.querySelectorAll('[data-pref]')) {
    const value = store[control.dataset.pref] ?? control.dataset.default ?? '';
    if (control.tagName === 'BUTTON') control.setAttribute('aria-pressed', control.dataset.value === (value || 'serif'));
    else if (control.type === 'checkbox') control.checked = value === '1';
    else control.value = value;
  }
}

const toggleFocus = () => {
  if (!document.body.classList.contains('reading')) return;
  store.focus = document.body.classList.toggle('focus') ? '1' : '';
};

const post = (url, data) => fetch(url, { method: 'POST', body: new URLSearchParams(data), keepalive: true });

// Plain HTTP on a home network has no navigator.clipboard.
function copy(text) {
  const box = document.body.appendChild(document.createElement('textarea'));
  box.value = text;
  box.select();
  document.execCommand('copy');
  box.remove();
}

// ---- Reading progress ----
function trackProgress(article) {
  const content = article.querySelector('.content');
  const bar = document.getElementById('read');
  const left = document.getElementById('left');
  // How far the page has to scroll before the end of the text is on screen.
  const distance = () => content.getBoundingClientRect().bottom + scrollY - innerHeight;
  let saved = Number(article.dataset.progress);
  if (saved > 1 && saved < 95 && distance() > 0) scrollTo(0, distance() * saved / 100);

  let timer;
  addEventListener('scroll', () => {
    const total = distance();
    if (total < 200) return; // fits on the screen: nothing to track
    const now = Math.min(100, Math.max(0, Math.round(scrollY / total * 100)));
    if (bar) {
      bar.value = now;
      left.textContent = `${now}% · ${Math.ceil(left.dataset.minutes * (1 - now / 100))} min left`;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (now <= saved) return; // remember the furthest point read
      saved = now;
      post(`/items/${article.dataset.id}/progress`, { progress: now, ...(now === 100 && store.autoarchive === '1' && { archive: '1' }) });
    }, 700);
  }, { passive: true });
}

// ---- Highlights ----
// Finds the quote in the article, ignoring white space, and wraps each piece of it in <mark>.
// "pos" is how much text came before it, so a repeated sentence is marked in the right place.
function mark(content, quote, note, pos) {
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let flat = '';
  const at = [];
  for (let node; (node = walker.nextNode());) {
    for (let i = 0; i < node.data.length; i++) {
      if (/\s/.test(node.data[i])) continue;
      flat += node.data[i];
      at.push([node, i]);
    }
  }
  const want = quote.replace(/\s+/g, '');
  let start = want ? flat.indexOf(want, pos) : -1;
  if (start < 0 && want) start = flat.indexOf(want); // the article has changed since
  if (start < 0) return;
  const pieces = new Map(); // node -> [first, last]
  for (const [node, i] of at.slice(start, start + want.length)) {
    if (pieces.has(node)) pieces.get(node)[1] = i;
    else pieces.set(node, [i, i]);
  }
  for (const [node, [first, last]] of pieces) {
    const range = document.createRange();
    range.setStart(node, first);
    range.setEnd(node, last + 1);
    const wrapper = document.createElement('mark');
    if (note) wrapper.title = note;
    range.surroundContents(wrapper);
  }
}

function setUpHighlights(article) {
  const content = article.querySelector('.content');
  const bar = document.getElementById('selbar');
  for (const li of document.querySelectorAll('#marks li')) mark(content, li.dataset.quote, li.dataset.note, Number(li.dataset.pos));

  const selected = () => {
    const selection = getSelection();
    const inside = selection.rangeCount && !selection.isCollapsed && content.contains(selection.getRangeAt(0).commonAncestorContainer);
    return inside ? selection.toString().trim() : '';
  };
  let timer;
  document.addEventListener('selectionchange', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      bar.hidden = !selected();
      if (bar.hidden) return;
      const box = getSelection().getRangeAt(0).getBoundingClientRect();
      // Below the text on touch screens, where the phone's own menu sits above it.
      const above = box.top - bar.offsetHeight - 8;
      const top = matchMedia('(pointer: coarse)').matches || above < 70 ? box.bottom + 12 : above;
      bar.style.top = `${top + scrollY}px`;
      bar.style.left = `${Math.max(8, Math.min(box.left, innerWidth - bar.offsetWidth - 8)) + scrollX}px`;
    }, 200);
  });
  bar.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps the text selected
  bar.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-hl]')?.dataset.hl;
    const quote = selected();
    if (!action || !quote) return;
    if (action === 'copy') return copy(quote);
    const note = action === 'note' ? prompt('Note on this highlight') : '';
    if (note === null) return;
    const chosen = getSelection().getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(content);
    before.setEnd(chosen.startContainer, chosen.startOffset);
    const pos = before.toString().replace(/\s+/g, '').length;
    const reply = await post(`/items/${article.dataset.id}/highlight`, { quote, note, pos }).catch(() => null);
    if (!reply?.ok) return alert('The highlight could not be saved.');
    getSelection().removeAllRanges();
    if (note) location.reload(); // shows the note beside the article
    else mark(content, quote, '', pos);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  reflect();
  if (store.focus && document.body.classList.contains('reading')) document.body.classList.add('focus');
  const article = document.querySelector('article[data-id]');
  if (article) {
    setUpHighlights(article);
    trackProgress(article);
  }
  // Reload while something is processing, but never over anything being typed or ticked.
  if ('refresh' in document.body.dataset) {
    setInterval(() => {
      const busy = document.activeElement.matches('input, textarea, select')
        || document.querySelector('input[type="checkbox"]:checked:not([data-pref])')
        || document.querySelector('.pop[open]')
        || [...document.querySelectorAll('input:not([data-pref])')].some((i) => i.value !== i.defaultValue);
      if (!busy) location.reload();
    }, 5000);
  }
  // Reading speed test: one step on screen at a time, timing how long the passage is up.
  const test = document.querySelector('[data-readtest]');
  if (test) {
    let started;
    for (const button of test.querySelectorAll('[data-next]')) {
      button.addEventListener('click', () => {
        const step = button.dataset.next;
        if (step === 'read') started = performance.now();
        else test.elements.seconds.value = (performance.now() - started) / 1000;
        for (const el of test.querySelectorAll('[data-step]')) el.hidden = el.dataset.step !== step;
        scrollTo(0, 0);
      });
    }
  }
  const update = document.querySelector('[data-update]');
  if (update) followUpdate(update);
});

// Shows each step of a software update as the server works through it. While Shelf restarts the
// requests fail, so it says so and keeps asking; once the update is over the page reloads with the result.
function followUpdate(box) {
  const bar = box.querySelector('progress');
  const message = box.querySelector('[data-message]');
  const log = box.querySelector('.log');
  const poll = async () => {
    try {
      const res = await fetch('/update/progress', { cache: 'no-store' });
      if (!res.ok || res.redirected) throw new Error(res.status);
      const state = await res.json();
      if (!state.pending) return location.reload();
      message.textContent = state.message;
      log.textContent = state.log;
      const [, step, steps] = state.message.match(/Step (\d) of (\d)/) || [];
      if (step) Object.assign(bar, { max: steps, value: step });
    } catch {
      message.textContent = 'Shelf is restarting. This page carries on once it is back.';
    }
    setTimeout(poll, 2000);
  };
  setTimeout(poll, 2000);
}

document.addEventListener('click', (e) => {
  // A tap outside a menu closes it. So does one on a phone sheet's dimmed background, which belongs to the menu itself.
  for (const open of document.querySelectorAll('.pop[open]')) {
    if (!open.contains(e.target) || e.target === open || e.target.closest('[data-close]')) open.open = false;
  }
  if (e.target.closest('[data-do="focus"]')) toggleFocus();
  const choice = e.target.closest('button[data-pref]');
  if (choice) {
    store[choice.dataset.pref] = choice.dataset.value;
    apply();
    reflect();
  }
  const tag = e.target.closest('[data-tag]')?.dataset.tag;
  if (tag) {
    const box = document.getElementById('tags');
    const tags = box.value.split(',').map((t) => t.trim()).filter(Boolean);
    if (!tags.includes(tag)) box.value = [...tags, tag].join(', ');
  }
  const quote = e.target.closest('[data-copy]')?.dataset.copy;
  if (quote) copy(quote);
});

document.addEventListener('keydown', (e) => {
  const typing = e.target.matches('input, textarea, select');
  if (e.key === 'Escape') {
    for (const open of document.querySelectorAll('.pop[open]')) open.open = false;
    if (document.body.classList.contains('focus')) toggleFocus();
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'f') toggleFocus();
  const search = document.getElementById('search');
  if (e.key === '/' && search) {
    e.preventDefault();
    search.focus();
  }
});

// "input" so the sliders act while they are dragged.
document.addEventListener('input', (e) => {
  const name = e.target.dataset.pref;
  if (!name) return;
  store[name] = e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value;
  apply();
});

document.addEventListener('change', (e) => {
  if (e.target.matches('[data-submit]')) e.target.form.requestSubmit();
  if (!e.target.matches('[data-all]')) return;
  for (const box of document.querySelectorAll('input[name^="sel-"]')) box.checked = e.target.checked;
});

document.addEventListener('submit', (e) => {
  const button = e.submitter;
  const question = button?.dataset.confirm ?? e.target.dataset.confirm;
  if (question && !confirm(question)) return e.preventDefault();
  if (button?.dataset.busy) {
    button.textContent = button.dataset.busy;
    // Later, or the button's own name and value would be left out of what is sent.
    setTimeout(() => { button.disabled = true; });
  }
});

// The import box shows which file was chosen or dropped.
document.addEventListener('change', (e) => {
  const label = e.target.matches('.drop input[type="file"]') && e.target.closest('.drop').querySelector('[data-file-name]');
  if (label && e.target.files[0]) label.textContent = e.target.files[0].name;
});
