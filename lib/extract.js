// Fetching pages and turning them into clean, safe article HTML.
import { Readability } from '@mozilla/readability';
import createDOMPurify from 'dompurify';
import { JSDOM, VirtualConsole } from 'jsdom';

const MAX_PAGE_BYTES = 10 * 1024 * 1024;

const purify = createDOMPurify(new JSDOM('').window);
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// Saved pages are hostile input: everything rendered in the reader goes through here.
const clean = (dirty) => purify.sanitize(dirty, {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'dialog'],
  FORBID_ATTR: ['style', 'class', 'id'],
});

export function extract(body, url, contentType = 'text/html') {
  // No scripts run and no subresources load: that is jsdom's default.
  const dom = new JSDOM(body, { url, contentType, virtualConsole: new VirtualConsole() });
  const fallbackTitle = dom.window.document.title;
  // Read before Readability, which rearranges the document.
  const shared = dom.window.document.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.content;
  const article = new Readability(dom.window.document).parse();
  dom.window.close();
  const text = (article?.textContent ?? '').replace(/\s+/g, ' ').trim();
  let image = '';
  try {
    if (shared) image = new URL(shared, url).href;
  } catch { /* a malformed address just means no picture */ }
  return {
    image,
    title: article?.title || fallbackTitle || url,
    byline: article?.byline || '',
    site: article?.siteName || new URL(url).hostname.replace(/^www\./, ''),
    excerpt: (article?.excerpt || text).slice(0, 280),
    content: clean(article?.content || ''),
    text,
    words: text ? text.split(' ').length : 0,
  };
}

// ponytail: no private-network blocking, because only the signed-in owner can submit URLs.
// Add an address check here before letting anyone else use the server.
export async function fetchAndExtract(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) throw new Error(`The site returned ${res.status}. Try saving it with the browser extension.`);
  const type = res.headers.get('content-type') || 'text/html';
  if (!/html/i.test(type)) throw new Error(`Not a web page (${type.split(';')[0]}), so only the link was saved.`);

  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_PAGE_BYTES) throw new Error('The page is too large to save.');
    chunks.push(chunk);
  }
  return extract(Buffer.concat(chunks), res.url, type);
}
