// Only HTTPS, apart from a server on this computer: the access token travels with every request.
export function serverAddress(value) {
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('Use your https:// address. Your token is never sent over plain HTTP.');
  }
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

export async function request(server, key, path, options = {}) {
  const address = serverAddress(server) + path;
  // No cookies, and no redirects: the token goes to your server and nowhere else.
  const res = await fetch(address, {
    ...options, credentials: 'omit', redirect: 'error', headers: { ...options.headers, Authorization: `Bearer ${key}` },
  }).catch(() => { throw new Error('Could not reach the server at that address.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server returned ${res.status}.`);
  return data;
}

export const canSave = (url) => /^https?:/.test(url || '');

// Send the page as you see it, so pages behind a login still save.
// Browser-internal pages refuse scripts; the server then fetches the address itself.
export async function savePage(tab) {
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
  return save({ url: tab.url, title: tab.title, html: page?.result });
}

export async function save(payload) {
  const { server, key } = await chrome.storage.local.get(['server', 'key']);
  if (!server || !key) throw new Error('Connect the extension in its options first.');
  const data = await request(server, key, '/api/save', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  return { ...data, link: `${serverAddress(server)}/items/${Number(data.id)}` };
}
