/**
 * Content hash of the shipped game data: every file under public/game-data (catalog and farm JSON, farm background
 * PNGs, sprite textures), with its relative path. It names the runtime game-data cache, so any re-extract — even a
 * sprite-only one — invalidates it.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
}

export function gameDataVersion(root = 'public/game-data'): string {
  const h = createHash('sha256');
  const rel = files(root).map((f) => relative(root, f).split(sep).join('/')).sort();
  for (const f of rel) h.update(f).update('\0').update(readFileSync(join(root, f))).update('\0');
  return h.digest('hex').slice(0, 10);
}
