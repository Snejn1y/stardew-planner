/**
 * Eraser: a tap removes only the topmost placement on its tile; a drag (more than one tile) removes everything on
 * every tile it passes, both layers, the first tile included. Farmhouse/Greenhouse stay. One undo step per stroke.
 */
import { describe, it, expect } from 'vitest';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore } from '../../src/ui/store';
import { InputController, type InputAction, type PointerLike } from '../../src/core/input/controller';

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const PATH = '(FL)6'; // Wood Path
const SPRINKLER = '(O)645';
const FENCE = 'fence:322';
const SCARECROW = '(BC)8';
const SILO = '(BLD)Silo';

let seq = 0;
const make = () => createStore({ map, catalog, uid: () => `e${seq++}` });
type S = ReturnType<typeof make>;
const at = (s: S, x: number, y: number) => s.getState().plan.placements.filter((p) => p.x === x && p.y === y).map((p) => p.itemId).sort();
const count = (s: S, id: string) => s.getState().plan.placements.filter((p) => p.itemId === id).length;
const put = (s: S, id: string, tiles: [number, number][]) => {
  s.selectItem(id);
  const r = s.applyStroke(tiles.map(([tx, ty]) => ({ tx, ty })));
  expect(r.placed).toBe(tiles.length);
};
const row = (n: number, y = area.y): [number, number][] => Array.from({ length: n }, (_, i) => [area.x + i, y]);

/** The user's farm: a row of 6 wood paths, some under objects. */
function mixedRow(): S {
  const s = make();
  put(s, PATH, row(6));
  put(s, SPRINKLER, [[area.x + 1, area.y]]);
  put(s, FENCE, [[area.x + 3, area.y]]);
  put(s, SCARECROW, [[area.x + 4, area.y]]);
  s.setMode('erase');
  return s;
}

/** Sends one stroke to the store the way MapView does. */
function stroke(s: S, batches: [number, number][][]) {
  s.beginStroke();
  for (const b of batches) s.erase(b.map(([tx, ty]) => ({ tx, ty })));
  s.endStroke();
}

describe('eraser', () => {
  it('a drag across a mixed row removes the objects and every wood path under and between them, as one undo step', () => {
    const s = mixedRow();
    stroke(s, [[[area.x, area.y]], row(6).slice(1)]);
    for (let i = 0; i < 6; i++) expect(at(s, area.x + i, area.y)).toEqual([]);
    s.undo();
    expect(count(s, PATH)).toBe(6);
    expect(count(s, SPRINKLER) + count(s, FENCE) + count(s, SCARECROW)).toBe(3);
    expect(s.getState().canUndo).toBe(true); // only the stroke was undone
  });

  it('the first tile of a drag is cleared fully too (it was only a tap until the second tile came)', () => {
    const s = mixedRow();
    stroke(s, [[[area.x + 1, area.y]], [[area.x + 2, area.y]]]);
    expect(at(s, area.x + 1, area.y)).toEqual([]);
    expect(at(s, area.x + 2, area.y)).toEqual([]);
    expect(at(s, area.x, area.y)).toEqual([PATH]);
  });

  it('a tap removes only the topmost placement; tapping again removes what was under it', () => {
    const s = mixedRow();
    stroke(s, [[[area.x + 1, area.y]]]);
    expect(at(s, area.x + 1, area.y)).toEqual([PATH]);
    stroke(s, [[[area.x + 1, area.y]]]);
    expect(at(s, area.x + 1, area.y)).toEqual([]);
    s.undo();
    expect(at(s, area.x + 1, area.y)).toEqual([PATH]);
  });

  it('a drag through a multi-tile building removes it and the paths on the passed tiles, not on tiles it never visited', () => {
    const s = make();
    put(s, PATH, [[area.x, area.y + 1], [area.x + 1, area.y + 1], [area.x + 1, area.y], [area.x + 4, area.y + 1]]);
    put(s, SILO, [[area.x, area.y]]); // 3x3, flooring stays under it
    expect(count(s, PATH)).toBe(4);
    s.setMode('erase');
    stroke(s, [row(6, area.y + 1)]);
    expect(count(s, SILO)).toBe(0);
    expect(s.getState().plan.placements.filter((p) => p.itemId === PATH).map((p) => [p.x, p.y])).toEqual([[area.x + 1, area.y]]);
  });

  /** InputController → store, wired like MapView. Tile (area.x + i, area.y) is at screen x = 32 i + 16 (scale 2). */
  function wired(s: S) {
    const cam = { x: area.x * 16, y: area.y * 16, scale: 2 };
    let drag = false;
    const ctl = new InputController({
      getCamera: () => cam, getMode: () => s.getState().mode, getViewSize: () => ({ w: 2000, h: 2000 }), now: () => 0,
      emit: (a: InputAction) => {
        if (a.type === 'strokeStart') { drag = false; s.beginStroke(); }
        else if (a.type === 'strokeDrag') { drag = true; s.erase([], true); }
        else if (a.type === 'strokeTiles') s.erase(a.tiles, drag);
        else if (a.type === 'strokeEnd') s.endStroke();
      },
    });
    const pen = (x: number, buttons = 1): PointerLike => ({ pointerId: 2, pointerType: 'pen', clientX: x, clientY: 16, button: 0, buttons });
    return (xs: number[]) => {
      ctl.pointerDown(pen(xs[0]));
      for (const x of xs.slice(1)) ctl.pointerMove(pen(x));
      ctl.pointerUp(pen(xs[xs.length - 1], 0));
    };
  }

  it('a fast drag with sparse pointer samples clears every tile in between (controller → store, like MapView)', () => {
    const s = mixedRow();
    wired(s)([16, 5 * 32 + 16]); // one sample jumps five tiles
    for (let i = 0; i < 6; i++) expect(at(s, area.x + i, area.y)).toEqual([]);
  });

  it('a Pencil tap that wobbles 3 px across a tile edge stays a tap: only the topmost on the first tile', () => {
    const s = mixedRow();
    wired(s)([32 + 30, 64 + 1]); // down in tile 1 (sprinkler on path), 3 px later in tile 2 (path)
    expect(at(s, area.x + 1, area.y)).toEqual([PATH]);
    expect(at(s, area.x + 2, area.y)).toEqual([PATH]);
    expect(s.getState().canUndo).toBe(true);
  });

  it('once a stroke is a drag, the tiles visited during the wobble are cleared too', () => {
    const s = mixedRow();
    s.beginStroke();
    s.erase([{ tx: area.x + 1, ty: area.y }], false);
    s.erase([{ tx: area.x + 2, ty: area.y }], false);
    expect(at(s, area.x + 1, area.y)).toEqual([PATH]);
    expect(at(s, area.x + 2, area.y)).toEqual([PATH]);
    expect(s.erasedTiles()).toEqual([]);
    s.erase([], true);
    expect(at(s, area.x + 1, area.y)).toEqual([]);
    expect(at(s, area.x + 2, area.y)).toEqual([]);
    expect(s.erasedTiles()).toHaveLength(2);
    s.erase([{ tx: area.x + 3, ty: area.y }], true);
    expect(at(s, area.x + 3, area.y)).toEqual([]);
    s.endStroke();
    s.undo();
    expect(count(s, PATH)).toBe(6);
  });

  it('a drag keeps the Farmhouse but clears the ground under and around it', () => {
    const s = make();
    const fh = s.getState().plan.placements.find((p) => p.itemId === '(BLD)Farmhouse')!;
    s.setMode('erase');
    stroke(s, [[[fh.x + 1, fh.y + 1]], [[fh.x + 2, fh.y + 1]]]);
    expect(s.getState().plan.placements.some((p) => p.uid === fh.uid)).toBe(true);
  });

  it('erase() outside a stroke with several tiles is a drag; with one tile a tap', () => {
    const s = mixedRow();
    s.erase([{ tx: area.x + 3, ty: area.y }]);
    expect(at(s, area.x + 3, area.y)).toEqual([PATH]);
    s.erase([{ tx: area.x + 4, ty: area.y }, { tx: area.x + 5, ty: area.y }]);
    expect(at(s, area.x + 4, area.y)).toEqual([]);
    expect(at(s, area.x + 5, area.y)).toEqual([]);
  });
});
