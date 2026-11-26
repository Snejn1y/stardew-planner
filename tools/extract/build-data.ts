import { existsSync } from 'node:fs';
import { CONTENT_DIR, FARMS } from './config';
import { unpack } from './unpack';
import { buildFarmMap } from './maps';

const args = process.argv.slice(2);
/** A run with no step flags does every step except unpack. */
const STEPS = ['--maps'];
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
}

main().catch((e) => { console.error(e); process.exit(1); });
