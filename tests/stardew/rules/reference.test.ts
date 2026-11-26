import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { FarmTypeId } from '../../../src/stardew/data/types';
import { canPlace } from '../../../src/stardew/rules/place';
import { ctxOf, defaults, loadFarm } from './helpers';

/** Border cases from tests/fixtures/reference-cases.json; docs/reference-cases.md is the in-game checklist for them. */
interface RefCase { id: string; farm: FarmTypeId; itemId: string; x: number; y: number; expectedOk: boolean; verified: boolean; note: string }
const cases: RefCase[] = JSON.parse(readFileSync('tests/fixtures/reference-cases.json', 'utf8'));

describe('reference cases (default buildings present)', () => {
  it.each(cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const map = loadFarm(c.farm);
    expect(canPlace(ctxOf(map, defaults(map)), c.itemId, c.x, c.y).ok).toBe(c.expectedOk);
  });
});
