import { existsSync } from 'node:fs';
import { CONTENT_DIR, FARMS } from './config';
import { unpack } from './unpack';
import { buildFarmMap } from './maps';
import { buildCatalogCore, writeCatalog } from './catalog/core';
import { copyTextures } from './textures';

const args = process.argv.slice(2);
/** A run with no step flags does every step except unpack. */
const STEPS = ['--maps', '--catalog'];
const runAll = !args.some((a) => STEPS.includes(a));

async function main() {
  if (args.includes('--unpack')) {
    if (existsSync(CONTENT_DIR) && !args.includes('--force')) {
      console.log(`${CONTENT_DIR} exists; skipping unpack (use --force to redo)`);
    } else {
      await unpack();
    }
  }
  if (runAll || args.includes('--maps')) {
    for (const farm of FARMS) {
      const map = await buildFarmMap(farm.id);
      console.log(`maps: ${farm.id} ${map.width}x${map.height}, ${map.permanentBushes.length} permanent bushes`);
    }
  }
  if (runAll || args.includes('--catalog')) {
    const items = buildCatalogCore();
    copyTextures(items);
    writeCatalog(items);
    const count = (k: string) => items.filter((i) => i.id.startsWith(k)).length;
    console.log(`catalog: ${items.length} items (${count('(BLD)')} buildings, ${count('(BC)')} big craftables, ${count('(O)')} objects)`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
