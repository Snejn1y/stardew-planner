import { describe, it, expect } from 'vitest';
import { tileLine, tileRect } from '../../../src/core/input/stroke';

const key = (t: { tx: number; ty: number }) => `${t.tx},${t.ty}`;

describe('tileLine', () => {
  it('tileLine has no duplicates and contains both endpoints', () => {
    const cases: [number, number, number, number][] = [
      [0, 0, 10, 3], [0, 0, 3, 10], [5, 5, -4, 2], [2, 7, 2, -3], [-3, 1, 6, 1], [0, 0, 7, 7], [4, 4, 4, 4], [9, 0, 0, 9],
    ];
    for (const [ax, ay, bx, by] of cases) {
      const line = tileLine({ tx: ax, ty: ay }, { tx: bx, ty: by });
      const keys = line.map(key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(line[0]).toEqual({ tx: ax, ty: ay });
      expect(line[line.length - 1]).toEqual({ tx: bx, ty: by });
      expect(line.length).toBe(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) + 1);
    }
  });

  it('consecutive tiles are 8-neighbours (no gaps)', () => {
    const line = tileLine({ tx: 0, ty: 0 }, { tx: 10, ty: 3 });
    for (let i = 1; i < line.length; i++) {
      expect(Math.abs(line[i].tx - line[i - 1].tx)).toBeLessThanOrEqual(1);
      expect(Math.abs(line[i].ty - line[i - 1].ty)).toBeLessThanOrEqual(1);
    }
  });

  it('single point', () => {
    expect(tileLine({ tx: 3, ty: 4 }, { tx: 3, ty: 4 })).toEqual([{ tx: 3, ty: 4 }]);
  });
});

describe('tileRect', () => {
  it('covers w*h tiles inclusive regardless of corner order', () => {
    const r = tileRect({ tx: 5, ty: 1 }, { tx: 2, ty: 3 });
    expect(r.length).toBe(4 * 3);
    expect(new Set(r.map(key)).size).toBe(12);
    for (const t of r) {
      expect(t.tx).toBeGreaterThanOrEqual(2);
      expect(t.tx).toBeLessThanOrEqual(5);
      expect(t.ty).toBeGreaterThanOrEqual(1);
      expect(t.ty).toBeLessThanOrEqual(3);
    }
  });

  it('single tile', () => {
    expect(tileRect({ tx: 1, ty: 1 }, { tx: 1, ty: 1 })).toEqual([{ tx: 1, ty: 1 }]);
  });
});
