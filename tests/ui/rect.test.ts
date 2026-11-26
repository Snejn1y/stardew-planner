/** Rectangle tool variants: outline (Рамка) and fill (Заливка), per-item defaults and remembered choices. */
import { describe, it, expect } from 'vitest';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore, type KeyValueStorage } from '../../src/ui/store';
import { tileRect } from '../../src/core/input/stroke';

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const FENCE = 'fence:322';
const GATE = 'fence:325';
const PATH = '(FL)6';
const TABLE = '(F)1120'; // Oak Table, 2x2

function memStorage(init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}
let seq = 0;
const make = (storage = memStorage()) => createStore({ map, catalog, storage, uid: () => `r${seq++}` });
const rect = (w: number, h: number) => tileRect({ tx: area.x, ty: area.y }, { tx: area.x + w - 1, ty: area.y + h - 1 });
const where = (s: ReturnType<typeof make>, id: string) =>
  s.getState().plan.placements.filter((p) => p.itemId === id).map((p) => `${p.x - area.x},${p.y - area.y}`).sort();

describe('rectangle variants', () => {
  it('fences and gates default to outline, everything else to fill', () => {
    const s = make();
    for (const id of [FENCE, GATE, 'fence:298']) expect(s.rectVariantFor(id)).toBe('outline');
    for (const id of [PATH, TABLE, '(O)645', 'hoedirt']) expect(s.rectVariantFor(id)).toBe('fill');
  });

  it('a fence rectangle places only the frame, as one undo step', () => {
    const s = make();
    s.selectItem(FENCE);
    s.setMode('rect');
    s.beginStroke();
    s.applyStroke(s.rectTargets(rect(4, 3)));
    s.endStroke();
    expect(where(s, FENCE)).toEqual(['0,0', '0,1', '0,2', '1,0', '1,2', '2,0', '2,2', '3,0', '3,1', '3,2']);
    s.undo();
    expect(where(s, FENCE)).toEqual([]);
  });

  it('fill places every tile (paths default)', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke(s.rectTargets(rect(3, 3)));
    expect(where(s, PATH)).toHaveLength(9);
  });

  it('a 2x2 item outline steps by its footprint; a 1-tall rectangle is a line', () => {
    const s = make();
    s.selectItem(TABLE);
    s.setRectVariant('outline');
    expect(s.rectTargets(rect(6, 6)).map((t) => `${t.tx - area.x},${t.ty - area.y}`).sort())
      .toEqual(['0,0', '0,2', '0,4', '2,0', '2,4', '4,0', '4,2', '4,4']);
    s.selectItem(FENCE);
    expect(s.rectTargets(rect(5, 1))).toEqual(rect(5, 1));
  });

  it('the chosen variant is remembered per item, across launches', () => {
    const storage = memStorage();
    const s = make(storage);
    s.selectItem(FENCE);
    s.setRectVariant('fill');
    s.selectItem(PATH);
    s.setRectVariant('outline');
    s.selectItem('(O)645');
    expect(s.getState().rectVariant).toBe('fill'); // untouched items keep their default
    const again = make(storage);
    expect(again.rectVariantFor(FENCE)).toBe('fill');
    expect(again.rectVariantFor(PATH)).toBe('outline');
    expect(again.rectVariantFor(GATE)).toBe('outline');
    again.selectItem(FENCE);
    expect(again.getState().rectVariant).toBe('fill');
    expect(again.getState().selectedItem).toBe(FENCE);
  });

  it('broken stored variants fall back to the defaults', () => {
    const s = make(memStorage({ 'sfp.rectVariant': '{nope' }));
    expect(s.rectVariantFor(FENCE)).toBe('outline');
    const t = make(memStorage({ 'sfp.rectVariant': JSON.stringify({ [FENCE]: 'weird', [PATH]: 'outline' }) }));
    expect(t.rectVariantFor(FENCE)).toBe('outline');
    expect(t.rectVariantFor(PATH)).toBe('outline');
  });

  /** Preview vs commit for the selected item over a rectangle: same anchors, same red tiles. */
  function previewMatchesCommit(s: ReturnType<typeof make>, id: string, tiles: ReturnType<typeof rect>) {
    const before = new Set(s.getState().plan.placements.map((p) => p.uid));
    const pv = s.rectPreview(tiles);
    s.beginStroke();
    const r = s.applyStroke(s.rectTargets(tiles));
    s.endStroke();
    const placed = s.getState().plan.placements.filter((p) => !before.has(p.uid) && p.itemId === id).map((p) => `${p.x},${p.y}`).sort();
    expect(pv.anchors.map((t) => `${t.tx},${t.ty}`).sort()).toEqual(placed);
    const item = catalog.items.find((i) => i.id === id)!;
    const green = new Set(pv.anchors.flatMap((t) => Array.from({ length: item.footprint.w * item.footprint.h },
      (_, k) => `${t.tx + (k % item.footprint.w)},${t.ty + Math.floor(k / item.footprint.w)}`)));
    expect(pv.tiles.filter((_, i) => pv.ok[i]).map((t) => `${t.tx},${t.ty}`).sort()).toEqual([...green].sort());
    expect(pv.tiles.filter((_, i) => !pv.ok[i]).map((t) => `${t.tx},${t.ty}`).sort()).toEqual(r.refused.map(([x, y]) => `${x},${y}`).sort());
    return placed;
  }

  it('fill preview of a 2x2 item equals what the commit places (whole footprints), on a mixed valid/invalid area', () => {
    const s = make();
    s.selectItem('(O)645');
    s.applyStroke([{ tx: area.x + 2, ty: area.y }, { tx: area.x + 1, ty: area.y + 3 }, { tx: area.x + 4, ty: area.y + 4 }]);
    s.selectItem(TABLE);
    s.setMode('rect');
    expect(s.getState().rectVariant).toBe('fill');
    const placed = previewMatchesCommit(s, TABLE, rect(6, 6));
    expect(placed.length).toBeGreaterThan(2);
    s.undo();
    // The same at the map edge (unplaceable tiles) and for a frame.
    s.setRectVariant('outline');
    previewMatchesCommit(s, TABLE, rect(6, 6));
  });

  it('fill preview equals the commit for 1x1 items too (fences set to fill, paths)', () => {
    const s = make();
    s.selectItem('(O)645');
    s.applyStroke([{ tx: area.x + 1, ty: area.y + 1 }]);
    s.selectItem(FENCE);
    s.setRectVariant('fill');
    expect(previewMatchesCommit(s, FENCE, rect(3, 3))).toHaveLength(8);
    s.selectItem(PATH);
    previewMatchesCommit(s, PATH, tileRect({ tx: 0, ty: 0 }, { tx: 4, ty: 4 }).map((t) => t)); // the corner of the map: mostly refused
  });
});
