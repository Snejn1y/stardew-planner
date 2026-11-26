import { copyFileSync, existsSync, mkdirSync, openSync, readSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CatalogItem } from '../../src/stardew/data/types';
import { CONTENT_DIR } from './config';

export const TEXTURES_OUT_DIR = 'public/game-data/stardew/textures';
/** URL prefix (relative to the app base) under which TEXTURES_OUT_DIR is served. */
const TEXTURES_URL = 'game-data/stardew/textures';

/** Game asset name ("Buildings\\Barn") → path relative to the content root, without extension. */
const assetPath = (asset: string) => asset.replace(/\\/g, '/');

/** Game asset name → app-relative texture URL used in SpriteRef.texture. */
export function textureUrl(asset: string): string {
  return `${TEXTURES_URL}/${assetPath(asset)}.png`;
}

/** Pixel size of an unpacked texture (Texture2D.Bounds), read from the PNG IHDR chunk. */
export function textureSize(asset: string): { w: number; h: number } {
  const fd = openSync(join(CONTENT_DIR, `${assetPath(asset)}.png`), 'r');
  try {
    const buf = Buffer.alloc(24);
    readSync(fd, buf, 0, 24, 0);
    if (buf.toString('latin1', 12, 16) !== 'IHDR') throw new Error(`${asset}: not a PNG`);
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  } finally {
    closeSync(fd);
  }
}

/** Copy every texture referenced by the items from the unpacked content into TEXTURES_OUT_DIR. */
export function copyTextures(items: CatalogItem[]): void {
  const urls = new Set(items.map((i) => i.sprite.texture));
  for (const url of urls) {
    if (!url.startsWith(`${TEXTURES_URL}/`)) throw new Error(`unexpected texture url ${url}`);
    const rel = url.slice(TEXTURES_URL.length + 1);
    const src = join(CONTENT_DIR, rel);
    if (!existsSync(src)) throw new Error(`texture missing in content: ${src}`);
    const dest = join(TEXTURES_OUT_DIR, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
  }
}
