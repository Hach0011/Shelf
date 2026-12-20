// Small local copies of each item's picture. Hotlinking is unreliable: some sites block it, and
// Instagram's image addresses expire.
import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fetchPublic, isInternal } from './net.js';

const run = promisify(execFile);
const MAX_BYTES = 8 * 1024 * 1024;

// The page's author picks the picture's address, not the owner, so it must not reach into the
// local network unless it is on the very host the admin chose to save from. Invited users get no exception.
// ponytail: for the admin the name is checked before fetching, so a DNS rebind could still slip through.
async function allowed(url, pageHost) {
  if (!['http:', 'https:'].includes(url.protocol)) return false;
  if (url.hostname === pageHost) return true;
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  return addresses.every((a) => !isInternal(a.address));
}

// Only real pictures reach ffmpeg, which would otherwise also open playlists and the like.
const isPicture = (b) => b.length > 12 && (b.readUInt16BE(0) === 0xffd8 || b.toString('latin1', 1, 4) === 'PNG'
  || b.toString('latin1', 0, 4) === 'GIF8' || b.toString('latin1', 8, 12) === 'WEBP');

async function download(source, pageUrl, trusted) {
  let url = new URL(source, pageUrl);
  for (let hop = 0; hop < 4; hop++) {
    if (trusted && !await allowed(url, new URL(pageUrl).hostname)) return null;
    const res = await (trusted ? fetch : fetchPublic)(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = new URL(res.headers.get('location'), url);
      continue;
    }
    if (!res.ok) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_BYTES) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  return null;
}

export async function makeThumb(source, pageUrl, file, trusted = false) {
  const picture = await download(source, pageUrl, trusted);
  if (!picture || !isPicture(picture)) return false;
  await mkdir(path.dirname(file), { recursive: true });
  const original = `${file}.original`;
  try {
    await writeFile(original, picture);
    await run('ffmpeg', ['-v', 'error', '-y', '-i', original, '-frames:v', '1', '-vf',
      'scale=320:320:force_original_aspect_ratio=decrease:force_divisible_by=2', '-f', 'mjpeg', file], { timeout: 30_000 });
    return true;
  } finally {
    await rm(original, { force: true });
  }
}
