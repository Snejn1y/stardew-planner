import { existsSync } from 'node:fs';
import { CONTENT_DIR, FARMS } from './config';
import { unpack } from './unpack';
import { buildFarmMap } from './maps';
import { buildCatalog } from './catalog/index';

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
    const { items } = buildCatalog();
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
    console.log(`catalog: ${items.length} items (${[...counts].map(([k, n]) => `${n} ${k}`).join(', ')})`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
