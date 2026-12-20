// Right-click "Save link to Shelf" and "Save page to Shelf".
import { save, savePage, canSave } from './api.js';

// Versions before 2.0 kept your server password here.
chrome.storage.local.remove('token');
// Nothing running inside a web page can read the extension's storage.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

// The menu can be turned off in the options.
async function menus() {
  const { menu = true } = await chrome.storage.local.get('menu');
  await chrome.contextMenus.removeAll();
  if (!menu) return;
  chrome.contextMenus.create({ id: 'save-link', title: 'Save link to Shelf', contexts: ['link'] });
  chrome.contextMenus.create({ id: 'save-page', title: 'Save page to Shelf', contexts: ['page'] });
}
chrome.runtime.onInstalled.addListener(menus);
chrome.storage.onChanged.addListener((changes) => { if ('menu' in changes) menus(); });

async function badge(text, color, title) {
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title });
}

chrome.contextMenus.onClicked.addListener(async ({ menuItemId, linkUrl }, tab) => {
  let error = '';
  await badge('…', '#2f5bd3', 'Saving to Shelf');
  try {
    if (menuItemId === 'save-page' && !canSave(tab?.url)) throw new Error("This page can't be saved.");
    const result = menuItemId === 'save-page' ? await savePage(tab) : await save({ url: linkUrl });
    if (result.state === 'error') error = `Link saved. ${result.error}`;
  } catch (err) {
    error = err.message;
  }
  await badge(error ? '!' : '✓', error ? '#b4432f' : '#2e8063', error || 'Saved to Shelf');
  setTimeout(() => badge('', '#2f5bd3', 'Save to Shelf'), 4000);
});
