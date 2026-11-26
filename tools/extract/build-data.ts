import { existsSync } from 'node:fs';
import { CONTENT_DIR } from './config';
import { unpack } from './unpack';

const args = process.argv.slice(2);

async function main() {
  if (args.includes('--unpack')) {
    if (existsSync(CONTENT_DIR) && !args.includes('--force')) {
      console.log(`${CONTENT_DIR} exists; skipping unpack (use --force to redo)`);
    } else {
      await unpack();
    }
  }
  console.log('nothing to extract yet');
}

main().catch((e) => { console.error(e); process.exit(1); });
