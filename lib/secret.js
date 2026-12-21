// Claude API keys are stored encrypted, so a copy of the database file on its own doesn't reveal them.
// The key is SECRET_KEY from .env if that's set, otherwise a random one kept in the data folder.
import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PREFIX = 'enc:';
let master;
function masterKey() {
  if (master) return master;
  if (process.env.SECRET_KEY) return (master = crypto.createHash('sha256').update(process.env.SECRET_KEY).digest());
  const file = path.join(path.resolve(process.env.DATA_DIR || 'data'), 'secret.key');
  try {
    master = Buffer.from(readFileSync(file, 'utf8'), 'hex');
  } catch {
    writeFileSync(file, (master = crypto.randomBytes(32)).toString('hex'), { mode: 0o600, flag: 'wx' });
  }
  return master;
}

export function seal(text) {
  if (!text || text.startsWith(PREFIX)) return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

// Text saved before keys were encrypted comes back as it is. A key that can't be opened counts as no key.
export function reveal(text) {
  if (!text?.startsWith(PREFIX)) return text ?? '';
  try {
    const raw = Buffer.from(text.slice(PREFIX.length), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
