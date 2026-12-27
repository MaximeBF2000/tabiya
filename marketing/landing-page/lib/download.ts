import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The one place that knows about the file people download. Name, version, size and checksum are read from the file itself, at build time. */
const dir = path.join(process.cwd(), 'public', 'downloads');
const file = readdirSync(dir).filter(f => /^Tabiya-[\d.]+-arm64\.dmg$/.test(f)).sort().at(-1);
if (!file) throw new Error('No Tabiya-<version>-arm64.dmg in public/downloads');
const bytes = readFileSync(path.join(dir, file));

export const DOWNLOAD = {
  file,
  url: process.env.NEXT_PUBLIC_DOWNLOAD_URL || `/downloads/${file}`,
  version: file.match(/-([\d.]+)-/)![1],
  size: `${(bytes.length / 1e6).toFixed(1)} MB`,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
