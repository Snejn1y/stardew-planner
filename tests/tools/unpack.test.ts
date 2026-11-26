import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { CONTENT_DIR, FARMS } from '../../tools/extract/config';
import { planCopies } from '../../tools/extract/unpack';

const required = process.env.CI_REQUIRE_CONTENT === '1';
const present = existsSync(CONTENT_DIR);
if (!present && !required) {
  console.warn(`[unpack.test] SKIPPED: ${CONTENT_DIR} is absent (run: npx tsx tools/extract/unpack.ts)`);
}

const DATA_FILES = [
  'Buildings', 'BigCraftables', 'Objects', 'Crops', 'FruitTrees',
  'WildTrees', 'Furniture', 'FloorsAndPaths', 'Fences',
].map((n) => `Data/${n}.json`);

describe.skipIf(!present && !required)('unpack', () => {
  it('unpacked content has every farm map and data file', () => {
    const expected = [...FARMS.map((f) => `Maps/${f.mapFile}.tmx`), ...DATA_FILES];
    const missing = expected.filter((p) => !existsSync(join(CONTENT_DIR, p)));
    expect(missing).toEqual([]);
  });
});

describe('planCopies', () => {
  it('copies exe plus only DLLs not already in the game folder', () => {
    const plan = planCopies(['Stardew Valley.dll', 'Newtonsoft.Json.dll'], ['Newtonsoft.Json.dll', 'SMAPI.Toolkit.dll', 'config.json']);
    expect(plan).toEqual(['StardewXnbHack.exe', 'SMAPI.Toolkit.dll']);
  });
  it('refuses when the exe already exists in the game folder', () => {
    expect(() => planCopies(['StardewXnbHack.exe'], [])).toThrow(/already exists/);
  });
});
