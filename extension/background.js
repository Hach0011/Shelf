// Right-click "Save link to Shelf".
import { save } from './api.js';

// Versions before 2.0 kept your server password here.
chrome.storage.local.remove('token');
// Nothing running inside a web page can read the extension's storage.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'save-link', title: 'Save link to Shelf', contexts: ['link'] });
});

chrome.contextMenus.onClicked.addListener(async ({ linkUrl }) => {
  let error = '';
  try {
    const result = await save({ url: linkUrl });
    if (result.state === 'error') error = `Link saved. ${result.error}`;
  } catch (err) {
    error = err.message;
  }
  await chrome.action.setBadgeText({ text: error ? '!' : '✓' });
  await chrome.action.setTitle({ title: error || 'Saved' });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 4000);
});
