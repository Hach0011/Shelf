// Small local copies of each item's picture. Hotlinking is unreliable: some sites block it, and
// Instagram's image addresses expire.
import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { BlockList } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MAX_BYTES = 8 * 1024 * 1024;

const internal = new BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) internal.addSubnet(address, bits);
internal.addAddress('::', 'ipv6');
internal.addAddress('::1', 'ipv6');
internal.addSubnet('fc00::', 7, 'ipv6');
internal.addSubnet('fe80::', 10, 'ipv6');

// The page's author picks the picture's address, not the owner, so it must not reach into the
// local network unless it is on the very host the owner chose to save from.
// ponytail: checks the name before fetching, so a DNS rebind could still slip through.
async function allowed(url, pageHost) {
  if (!['http:', 'https:'].includes(url.protocol)) return false;
  if (url.hostname === pageHost) return true;
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  return addresses.every((a) => !internal.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'));
}

// Only real pictures reach ffmpeg, which would otherwise also open playlists and the like.
const isPicture = (b) => b.length > 12 && (b.readUInt16BE(0) === 0xffd8 || b.toString('latin1', 1, 4) === 'PNG'
  || b.toString('latin1', 0, 4) === 'GIF8' || b.toString('latin1', 8, 12) === 'WEBP');

async function download(source, pageUrl) {
  let url = new URL(source, pageUrl);
  for (let hop = 0; hop < 4; hop++) {
    if (!await allowed(url, new URL(pageUrl).hostname)) return null;
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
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

export async function makeThumb(source, pageUrl, file) {
  const picture = await download(source, pageUrl);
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
