// Verschlüsselte Ablage für Zugangsdaten, die der Server im Klartext braucht (z. B. der Anthropic-Schlüssel eines Teams).
// Der Hauptschlüssel liegt getrennt von der Datenbank: in SECRET_KEY oder in <DATA_DIR>/secret.key.
// Wer nur die Datenbankdatei (oder ein Backup davon) in die Hand bekommt, kann damit nichts anfangen.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.ts';

let cached: Buffer | null = null;

function masterKey(): Buffer {
  if (cached) return cached;
  if (process.env.SECRET_KEY) {
    cached = crypto.createHash('sha256').update(process.env.SECRET_KEY).digest();
    return cached;
  }
  const file = path.join(DATA_DIR, 'secret.key');
  try {
    const key = fs.readFileSync(file);
    if (key.length === 32) {
      cached = key;
      return key;
    }
  } catch { /* gibt es noch nicht */ }
  const key = crypto.randomBytes(32);
  try {
    fs.writeFileSync(file, key, { mode: 0o600, flag: 'wx' });
    cached = key;
  } catch {
    // Jemand anderes war schneller – dessen Schlüssel gilt
    cached = fs.readFileSync(file);
  }
  return cached;
}

const b64 = (b: Buffer) => b.toString('base64url');

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(body)].join('.');
}

/** Gibt null zurück, wenn sich der Wert nicht (mehr) entschlüsseln lässt – etwa nach einem Umzug ohne secret.key. */
export function unseal(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !body) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
