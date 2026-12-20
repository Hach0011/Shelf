import { save } from './api.js';

const $ = (id) => document.getElementById(id);
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('save').disabled = true;
  $('status').textContent = 'Saving…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    // Send the page as you see it, so pages behind a login still save.
    // Browser-internal pages refuse scripts; the server then fetches the address itself.
    const [page] = await chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        // Form fields and scripts can hold passwords, card numbers and session keys, and an article needs none of them.
        func: () => {
          const copy = document.documentElement.cloneNode(true);
          copy.querySelectorAll('input, textarea, select, iframe, script:not([type="application/ld+json"]), meta[name*="csrf" i], meta[name*="token" i]')
            .forEach((el) => el.remove());
          return copy.outerHTML;
        },
      })
      .catch(() => []);
    const result = await save({ url: tab.url, title: tab.title, tags: $('tags').value, html: page?.result });
    const link = Object.assign(document.createElement('a'), { href: result.link, target: '_blank', textContent: 'Open it' });
    const message = result.state === 'error' ? `Link saved. ${result.error} ` : 'Saved. ';
    $('status').replaceChildren(message, link);
  } catch (err) {
    $('status').textContent = err.message;
    $('save').disabled = false;
  }
});
