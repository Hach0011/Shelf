// Instagram links: download with yt-dlp, sample frames, transcribe the audio, then ask Claude.
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describeVideo } from './ai.js';

const run = promisify(execFile);
const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const MAX_FRAMES = Number(process.env.VIDEO_MAX_FRAMES) || 20;

export function isInstagram(url) {
  const { hostname, pathname } = new URL(url);
  return /^(www\.)?instagram\.com$/.test(hostname) && /\/(reel|reels|p|tv)\//.test(pathname);
}

async function download(url, dir, useCookies) {
  const args = [
    '--playlist-items', '1', '--no-write-playlist-metafiles', '--no-progress',
    '--max-filesize', '200M', '--write-info-json', '--merge-output-format', 'mp4',
    '-o', path.join(dir, 'video.%(ext)s'),
  ];
  const cookies = path.join(DATA_DIR, 'cookies.txt');
  if (useCookies && existsSync(cookies)) {
    // yt-dlp rewrites its cookie file, so hand it a copy.
    await copyFile(cookies, path.join(dir, 'cookies.txt'));
    args.push('--cookies', path.join(dir, 'cookies.txt'));
  }
  try {
    await run('yt-dlp', [...args, '--', url], { timeout: 180_000 });
  } catch (err) {
    const reason = err.stderr?.match(/^ERROR: (.*)$/m)?.[1] || err.message;
    throw new Error(`Could not download the video: ${reason}`);
  }
  const files = await readdir(dir);
  const video = files.find((f) => /^video\.(mp4|webm|mkv|mov)$/.test(f));
  if (!video) throw new Error('No video was downloaded (it may be a photo post or over 200 MB).');
  const info = files.includes('video.info.json')
    ? JSON.parse(await readFile(path.join(dir, 'video.info.json'), 'utf8'))
    : {};
  return { video: path.join(dir, video), info };
}

async function sampleFrames(video, dir) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]);
  const duration = Number(stdout) || 60;
  const count = Math.min(MAX_FRAMES, Math.max(1, Math.ceil(duration / 2)));
  await run('ffmpeg', [
    '-v', 'error', '-i', video, '-vf', `fps=${count / duration},scale='min(720,iw)':-2`,
    '-frames:v', String(count), path.join(dir, 'frame%03d.jpg'),
  ]);
  const names = (await readdir(dir)).filter((f) => f.startsWith('frame')).sort();
  return Promise.all(names.map((f) => readFile(path.join(dir, f), 'base64')));
}

let transcriber;
async function transcribe(video) {
  // ponytail: first 30 minutes only; Instagram videos are far shorter.
  const { stdout } = await run(
    'ffmpeg',
    ['-v', 'error', '-i', video, '-vn', '-t', '1800', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 200 * 1024 * 1024 },
  );
  if (!stdout.length) return '';
  const { pipeline, env } = await import('@huggingface/transformers');
  env.cacheDir = path.join(DATA_DIR, 'models'); // downloaded on first use
  transcriber ??= pipeline('automatic-speech-recognition', process.env.WHISPER_MODEL || 'Xenova/whisper-base', { dtype: 'q8' });
  const audio = new Float32Array(new Uint8Array(stdout).buffer);
  const out = await (await transcriber)(audio, {
    chunk_length_s: 30,
    stride_length_s: 5,
    language: process.env.WHISPER_LANGUAGE || 'english',
    task: 'transcribe',
  });
  return out.text.trim();
}

export async function analyseFile({ video, info, url, dir, apiKey }) {
  const frames = await sampleFrames(video, dir);
  let transcript = '';
  let note = '';
  try {
    transcript = await transcribe(video);
  } catch (err) {
    transcriber = undefined;
    note = 'The audio could not be transcribed (or there is none), so this is based on the picture and caption.';
    console.warn('Transcription failed:', err.message);
  }
  const caption = info.description || '';
  const uploader = info.uploader || info.channel || '';
  const result = await describeVideo({ frames, caption, transcript, uploader, url, apiKey });
  return { ...result, caption, transcript, uploader, note, frame: frames[0] };
}

export async function analyseVideo(url, apiKey, useCookies = false) {
  // Checked first, so nobody waits for a download and transcription that can't be used.
  if (!apiKey) throw new Error('You have no Claude API key yet. Add yours in Settings, under Account.');
  const dir = await mkdtemp(path.join(tmpdir(), 'readlater-'));
  try {
    return await analyseFile({ ...(await download(url, dir, useCookies)), url, dir, apiKey });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
