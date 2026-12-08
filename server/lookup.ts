// Kleine Nachschlage-Helfer, die sowohl die API als auch Claudes Werkzeuge brauchen.
import fs from 'node:fs';
import { get } from './db.ts';
import { ID_RE } from './routes.ts';

export function memberByUsername(teamId: string, username: unknown): string | null {
  if (typeof username !== 'string' || !username.trim()) return null;
  const u = get<{ id: string }>(
    'SELECT u.id FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? AND u.username = ?',
    teamId, username.trim().replace(/^@/, ''),
  );
  return u?.id ?? null;
}
export function sprintRef(teamId: string, value: unknown): string | null {
  if (value === 'active') {
    return get<{ id: string }>("SELECT id FROM sprints WHERE team_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", teamId)?.id ?? null;
  }
  if (typeof value !== 'string' || !ID_RE.test(value)) return null;
  return get('SELECT 1 AS ok FROM sprints WHERE id = ? AND team_id = ?', value, teamId) ? value : null;
}

/** Liest Breite und Höhe aus dem Dateikopf (PNG, JPEG, GIF, WebP) – ohne Bildbibliothek. */
export function imageSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 30) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.toString('latin1', 0, 3) === 'GIF') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    return null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) { o++; continue; }
      const m = buf[o + 1];
      if (m === 0xff) { o++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { h: buf.readUInt16BE(o + 5), w: buf.readUInt16BE(o + 7) };
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
      o += 2 + buf.readUInt16BE(o + 2);
    }
  }
  return null;
}

export function readHead(file: string, bytes = 768 * 1024): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}
