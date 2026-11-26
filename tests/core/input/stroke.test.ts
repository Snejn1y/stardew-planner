import { describe, it, expect } from 'vitest';
import { placeGreedy, rectOutline, tileLine, tileRect } from '../../../src/core/input/stroke';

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

describe('rectOutline', () => {
  const t = (tx: number, ty: number) => ({ tx, ty });
  const keys = (ts: { tx: number; ty: number }[]) => ts.map((p) => `${p.tx},${p.ty}`).sort();

  it('1x1 footprint: the perimeter tiles of the rectangle, each once, any corner order', () => {
    const out = rectOutline(t(5, 3), t(2, 1), 1, 1);
    expect(out).toHaveLength(2 * 4 + 2 * 1); // 4 wide, 3 tall: 12 - 2 inner tiles
    expect(new Set(keys(out)).size).toBe(out.length);
    expect(keys(out)).not.toContain('3,2');
    expect(keys(out)).not.toContain('4,2');
    expect(keys(out)).toEqual(keys(rectOutline(t(2, 1), t(5, 3), 1, 1)));
  });

  it('a 1-wide or 1-tall rectangle is a line; a single tile is itself', () => {
    expect(keys(rectOutline(t(0, 0), t(0, 4), 1, 1))).toEqual(keys([0, 1, 2, 3, 4].map((y) => t(0, y))));
    expect(keys(rectOutline(t(0, 0), t(3, 0), 1, 1))).toEqual(keys([0, 1, 2, 3].map((x) => t(x, 0))));
    expect(rectOutline(t(7, 7), t(7, 7), 1, 1)).toEqual([t(7, 7)]);
  });

  it('a 2x2 footprint steps by its size along the perimeter, without overlaps', () => {
    const out = rectOutline(t(0, 0), t(7, 5), 2, 2); // 4 x 3 cells of 2x2
    expect(keys(out)).toEqual(keys([t(0, 0), t(2, 0), t(4, 0), t(6, 0), t(0, 2), t(6, 2), t(0, 4), t(2, 4), t(4, 4), t(6, 4)]));
  });

  it('a rectangle smaller than the footprint, or with a leftover, keeps whole cells inside it (at least one)', () => {
    expect(rectOutline(t(0, 0), t(0, 0), 2, 2)).toEqual([t(0, 0)]);
    expect(keys(rectOutline(t(0, 0), t(4, 1), 2, 2))).toEqual(keys([t(0, 0), t(2, 0)])); // 5 wide → 2 cells, 2 tall → 1 row
  });
});

describe('placeGreedy', () => {
  it('skips anchors whose footprint overlaps an accepted one, and anchors tryAt refuses', () => {
    const tiles = tileRect({ tx: 0, ty: 0 }, { tx: 4, ty: 1 });
    const tried: string[] = [];
    const out = placeGreedy(tiles, 2, 2, new Set(), (t) => { tried.push(`${t.tx},${t.ty}`); return t.tx !== 2; });
    expect(out).toEqual([{ tx: 0, ty: 0 }, { tx: 3, ty: 0 }]);
    expect(tried).toEqual(['0,0', '2,0', '3,0']); // every other anchor's footprint overlaps an accepted one
  });
});
