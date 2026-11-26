import { describe, expect, it } from 'vitest';
import type { CatalogItem } from '../../../src/stardew/data/types';
import {
  connectedSprite, fenceDrawSum, flooringMask, FENCE_DRAW_GUIDE, FLOOR_DRAW_GUIDE, FLOOR_DRAW_GUIDE_LIST, HOE_DIRT_DRAW_GUIDE,
  type NeighbourAt,
} from '../../../src/stardew/render/connect';
import { item } from '../rules/helpers';

const WOOD = item('fence:322'), STONE = item('fence:323'), GATE = item('fence:325');
const WOOD_FLOOR = item('(FL)0'), STONE_FLOOR = item('(FL)1'), WOOD_PATH = item('(FL)6'), STEPPING = item('(FL)9'), WALKWAY = item('(FL)12');
const DIRT = item('hoedirt');

type Around = Record<string, CatalogItem | 'offMap'>;
/** Neighbours from a sparse { "dx,dy": item | 'offMap' } map. */
const around = (m: Around): NeighbourAt => (dx, dy) => m[`${dx},${dy}`];
const sprite = (it: CatalogItem, m: Around, uid = 'u') => connectedSprite(it, it.sprite, around(m), uid)!;

/** Neighbours for a fence draw sum: up 1000, down 500, right 100, left 10. */
function fenceAround(sum: number, n: CatalogItem): Around {
  const m: Around = {};
  if (sum >= 1000) m['0,-1'] = n;
  if (sum % 1000 >= 500) m['0,1'] = n;
  if (sum % 500 >= 100) m['1,0'] = n;
  if (sum % 100 >= 10) m['-1,0'] = n;
  return m;
}

/** Neighbours for a 4-bit mask: N1 E2 S4 W8. */
function sideAround(mask: number, n: CatalogItem): Around {
  const m: Around = {};
  if (mask & 1) m['0,-1'] = n;
  if (mask & 2) m['1,0'] = n;
  if (mask & 4) m['0,1'] = n;
  if (mask & 8) m['-1,0'] = n;
  return m;
}

describe('decompiled draw tables', () => {
  it('Fence.populateFenceDrawGuide', () => {
    expect(FENCE_DRAW_GUIDE).toEqual({ 0: 5, 10: 9, 100: 10, 1000: 3, 500: 5, 1010: 8, 1100: 6, 1500: 3, 600: 0, 510: 2, 110: 7, 1600: 0, 1610: 4, 1510: 2, 1110: 7, 610: 4 });
  });
  it('Flooring.populateDrawGuide and drawGuideList (insertion order)', () => {
    expect(FLOOR_DRAW_GUIDE).toEqual({ 0: 0, 6: 1, 14: 2, 12: 3, 4: 16, 7: 17, 15: 18, 13: 19, 5: 32, 3: 33, 11: 34, 9: 35, 1: 48, 2: 49, 10: 50, 8: 51 });
    expect(FLOOR_DRAW_GUIDE_LIST).toEqual([0, 1, 2, 3, 16, 17, 18, 19, 32, 33, 34, 35, 48, 49, 50, 51]);
  });
  it('HoeDirt.populateDrawGuide', () => {
    expect(HOE_DIRT_DRAW_GUIDE).toEqual({ 0: 0, 8: 15, 2: 13, 1: 12, 4: 4, 9: 11, 3: 9, 5: 8, 6: 1, 12: 3, 10: 14, 7: 5, 15: 6, 13: 7, 11: 10, 14: 2 });
  });
});

describe('fences (Fence.getDrawSum / countsForDrawing / draw)', () => {
  it('sum: right 100, left 10, down 500, up 1000; only the same fence type counts', () => {
    expect(fenceDrawSum(WOOD, around({ '1,0': WOOD, '-1,0': WOOD, '0,1': WOOD, '0,-1': WOOD }))).toBe(1610);
    expect(fenceDrawSum(WOOD, around({ '1,0': STONE, '-1,0': WOOD }))).toBe(10);
    expect(fenceDrawSum(WOOD, around({ '1,0': GATE, '0,-1': WOOD }))).toBe(1000); // a gate never counts for others
    expect(fenceDrawSum(WOOD, around({ '1,0': 'offMap' }))).toBe(0);
  });
  it('a gate connects to any non-gate fence, never to another gate', () => {
    expect(fenceDrawSum(GATE, around({ '1,0': STONE, '-1,0': WOOD }))).toBe(110);
    expect(fenceDrawSum(GATE, around({ '1,0': GATE }))).toBe(0);
  });
  it('a fence piece is fenceDrawGuide[sum] in the 48 px wide texture, 16x32 drawn one tile up', () => {
    expect(WOOD.meta?.textureWidth).toBe(48);
    for (const [sum, idx] of Object.entries(FENCE_DRAW_GUIDE)) {
      const m = fenceAround(Number(sum), WOOD);
      expect(fenceDrawSum(WOOD, around(m)), `sum ${sum}`).toBe(Number(sum));
      expect(sprite(WOOD, m), `sum ${sum}`).toEqual({ ...WOOD.sprite, x: (idx * 16) % 48, y: Math.floor((idx * 16) / 48) * 32 });
    }
  });
  it('closed gate pieces by draw sum (Fence.draw), else the solo gate piece 17', () => {
    const tex = GATE.sprite.texture;
    expect(sprite(GATE, { '-1,0': WOOD })).toEqual({ texture: tex, x: 0, y: 192, w: 24, h: 48, offsetX: -4, offsetY: -32 });
    expect(sprite(GATE, { '1,0': WOOD })).toEqual({ texture: tex, x: 0, y: 240, w: 24, h: 48, offsetX: -4, offsetY: -32 });
    expect(sprite(GATE, { '0,-1': WOOD })).toEqual({ texture: tex, x: 0, y: 288, w: 24, h: 32, offsetX: 5, offsetY: -21 });
    expect(sprite(GATE, { '0,1': WOOD })).toEqual({ texture: tex, x: 0, y: 320, w: 24, h: 32, offsetX: 5, offsetY: -21 });
    expect(sprite(GATE, { '-1,0': WOOD, '1,0': WOOD })).toEqual({ texture: tex, x: 0, y: 128, w: 24, h: 32, offsetX: -4, offsetY: -16 });
    expect(sprite(GATE, { '0,-1': WOOD, '0,1': WOOD })).toEqual({
      texture: tex, x: 0, y: 160, w: 16, h: 16, offsetX: 5, offsetY: -21,
      overlays: [{ texture: tex, x: 0, y: 176, w: 16, h: 16, offsetX: 5, offsetY: -5 }],
    });
    expect(sprite(GATE, {})).toEqual(GATE.sprite);
    expect(sprite(GATE, { '-1,0': WOOD, '0,1': WOOD })).toEqual(GATE.sprite); // 510: no gate shape → solo piece 17
  });
});

describe('flooring (Flooring.gatherNeighbors / draw)', () => {
  it('mask: N1 E2 S4 W8 NE16 NW32 SE64 SW128; same floor only; off-map counts', () => {
    expect(flooringMask(WOOD_FLOOR, around({ '0,-1': WOOD_FLOOR, '1,0': WOOD_FLOOR, '0,1': WOOD_FLOOR, '-1,0': WOOD_FLOOR }))).toBe(15);
    expect(flooringMask(WOOD_FLOOR, around({ '1,-1': WOOD_FLOOR, '-1,-1': WOOD_FLOOR, '1,1': WOOD_FLOOR, '-1,1': WOOD_FLOOR }))).toBe(240);
    expect(flooringMask(WOOD_FLOOR, around({ '0,-1': STONE_FLOOR, '-1,0': 'offMap' }))).toBe(8);
  });
  it('the main piece is drawGuide[mask & 15] inside the 64x64 block at the texture corner (Path: no corner pieces)', () => {
    for (const [mask, n] of Object.entries(FLOOR_DRAW_GUIDE)) {
      expect(sprite(WOOD_PATH, sideAround(Number(mask), WOOD_PATH)), `mask ${mask}`)
        .toEqual({ ...WOOD_PATH.sprite, x: 128 + ((n * 16) % 256), y: 64 + Math.floor(n / 16) * 16 });
    }
  });
  it('Default: corner pieces (CornerSize 4) where two sides join but the diagonal is missing', () => {
    const tex = WOOD_FLOOR.sprite.texture;
    // N + W without NW → piece (64-4, 48-4) at the top-left.
    expect(sprite(WOOD_FLOOR, { '0,-1': WOOD_FLOOR, '-1,0': WOOD_FLOOR }).overlays).toEqual([{ texture: tex, x: 60, y: 44, w: 4, h: 4, offsetX: 0, offsetY: 0 }]);
    expect(sprite(WOOD_FLOOR, { '0,-1': WOOD_FLOOR, '-1,0': WOOD_FLOOR, '-1,-1': WOOD_FLOOR }).overlays).toBeUndefined();
    // All four sides, no diagonals → four corners in draw order NW, NE, SE (y 12), SW.
    const all = sprite(WOOD_FLOOR, sideAround(15, WOOD_FLOOR));
    expect(all).toMatchObject({ x: 32, y: 16 }); // drawGuide[15] = 18
    expect(all.overlays).toEqual([
      { texture: tex, x: 60, y: 44, w: 4, h: 4, offsetX: 0, offsetY: 0 },
      { texture: tex, x: 16, y: 44, w: 4, h: 4, offsetX: 12, offsetY: 0 },
      { texture: tex, x: 16, y: 0, w: 4, h: 4, offsetX: 12, offsetY: 12 },
      { texture: tex, x: 60, y: 0, w: 4, h: 4, offsetX: 0, offsetY: 12 },
    ]);
  });
  it('CornerDecorated: CornerSize 6, SE piece at 16 - size', () => {
    expect(WALKWAY.meta?.cornerSize).toBe(6);
    expect(WOOD_FLOOR.meta?.cornerSize).toBe(4);
    const s = sprite(WALKWAY, { '1,0': WALKWAY, '0,1': WALKWAY });
    expect(s.overlays).toEqual([{ texture: WALKWAY.sprite.texture, x: 16, y: 192, w: 6, h: 6, offsetX: 10, offsetY: 10 }]);
  });
  it('Random (Stepping Stone): one of drawGuideList per placement, independent of neighbours, stable per uid', () => {
    const a = sprite(STEPPING, {}, 'abc'), b = sprite(STEPPING, { '1,0': STEPPING }, 'abc');
    expect(a).toEqual(b);
    const views = new Set(Array.from({ length: 64 }, (_, i) => { const s = sprite(STEPPING, {}, `p${i}`); return `${s.x},${s.y}`; }));
    expect(views.size).toBeGreaterThan(4);
    for (const v of views) {
      const [x, y] = v.split(',').map(Number);
      expect(FLOOR_DRAW_GUIDE_LIST).toContain(((y - 128) / 16) * 16 + (x - 64) / 16);
    }
  });
  it('winter: the same selection applies to the season sprite corner', () => {
    const winter = WOOD_PATH.seasonSprites!.winter!;
    expect(connectedSprite(WOOD_PATH, winter, around({ '1,0': WOOD_PATH }), 'u')).toEqual({ ...winter, x: winter.x + 16, y: winter.y + 48 }); // mask 2 → 49
  });
});

describe('tilled soil (HoeDirt neighbour mask)', () => {
  it('drawGuide[mask] at (pos % 4 * 16, pos / 4 * 16); diagonals and off-map do not count', () => {
    for (const [mask, pos] of Object.entries(HOE_DIRT_DRAW_GUIDE)) {
      const m = { '1,1': DIRT, '-1,-1': 'offMap' as const, ...sideAround(Number(mask), DIRT) };
      expect(sprite(DIRT, m), `mask ${mask}`).toEqual({ ...DIRT.sprite, x: (pos % 4) * 16, y: Math.floor(pos / 4) * 16 });
    }
  });
});

it('other items are not connected', () => {
  expect(connectedSprite(item('(O)645'), item('(O)645').sprite, around({}), 'u')).toBeUndefined();
});
