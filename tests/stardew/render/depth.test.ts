import { describe, it, expect } from 'vitest';
import { mainZ } from '../../../src/stardew/render/depth';

describe('mainZ', () => {
  it('sorts 20000 placements by bottom y, then x, then plan order', () => {
    const n = 20000;
    // Deterministic pseudo-random positions with many ties (several placements per tile).
    const items = Array.from({ length: n }, (_, idx) => ({ idx, by: (idx * 7919) % 70, x: (idx * 104729) % 110 }));
    const byZ = [...items].sort((a, b) => mainZ(a.by, a.x, a.idx + 1) - mainZ(b.by, b.x, b.idx + 1));
    const expected = [...items].sort((a, b) => a.by - b.by || a.x - b.x || a.idx - b.idx);
    expect(byZ.map((i) => i.idx)).toEqual(expected.map((i) => i.idx));
  });

  it('keeps the last placement of a tile above an earlier one and below the next tile', () => {
    expect(mainZ(10, 5, 20000)).toBeGreaterThan(mainZ(10, 5, 19999));
    expect(mainZ(10, 5, 20000)).toBeLessThan(mainZ(10, 6, 0));
    expect(mainZ(10, 4095, 20000)).toBeLessThan(mainZ(11, 0, 0));
  });

  it('stays exact at the largest farm coordinates', () => {
    const z = mainZ(4095, 4095, 2 ** 20 - 1);
    expect(Number.isSafeInteger(z)).toBe(true);
    expect(z + 1).toBe(mainZ(4096, 0, 0));
  });
});
