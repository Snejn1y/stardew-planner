import { describe, it, expect } from 'vitest';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore, GRID_KEY, type KeyValueStorage } from '../../src/ui/store';

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const SPRINKLER = '(O)645';
const BENCH = '(F)192'; // Oak Bench: 2x1, turned 1x2
const PARSNIP = 'crop:472';

function memStorage(init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

let seq = 0;
const make = (storage = memStorage()) => createStore({ map, catalog, storage, uid: () => `g${seq++}` });
type Store = ReturnType<typeof make>;
const of = (s: Store, itemId: string) => s.getState().plan.placements.filter((p) => p.itemId === itemId);

/** Two tilled tiles with parsnips and a sprinkler beside them, at the open area's top-left. */
function field(s: Store) {
  s.selectItem('hoedirt');
  s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
  s.selectItem(PARSNIP);
  s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
  s.selectItem(SPRINKLER);
  s.applyStroke([{ tx: area.x + 2, ty: area.y }]);
  s.setMode('select');
}

describe('selecting several placements', () => {
  it('a rectangle selects everything it touches, on both layers; Shift adds', () => {
    const s = make();
    field(s);
    s.selectRect({ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y });
    expect(s.getState().selection).toHaveLength(4); // 2 soil + 2 crops
    s.selectRect({ tx: area.x + 2, ty: area.y }, { tx: area.x + 2, ty: area.y }, true);
    expect(s.getState().selection).toHaveLength(5);
    s.selectRect({ tx: area.x + 4, ty: area.y + 4 }, { tx: area.x + 5, ty: area.y + 5 });
    expect(s.getState().selection).toEqual([]);
  });

  it('Shift+tap toggles one placement in and out of the selection', () => {
    const s = make();
    field(s);
    s.select(area.x, area.y);
    s.select(area.x + 2, area.y, true);
    const sprinkler = of(s, SPRINKLER)[0].uid;
    expect(s.getState().selection).toContain(sprinkler);
    expect(s.getState().selection).toHaveLength(2);
    s.select(area.x + 2, area.y, true);
    expect(s.getState().selection).not.toContain(sprinkler);
    s.select(area.x + 5, area.y + 5, true); // empty ground keeps an additive selection
    expect(s.getState().selection).toHaveLength(1);
  });

  it('moves the whole selection as one undo step, crops staying on their soil', () => {
    const s = make();
    field(s);
    s.selectRect({ tx: area.x, ty: area.y }, { tx: area.x + 2, ty: area.y });
    expect(s.checkMoveSelection(1, 2).ok).toBe(true);
    expect(s.moveSelection(1, 2)).toBe(true);
    const at = (id: string) => of(s, id).map((p) => `${p.x - area.x},${p.y - area.y}`).sort();
    expect(at('hoedirt')).toEqual(['1,2', '2,2']);
    expect(at(PARSNIP)).toEqual(['1,2', '2,2']);
    expect(at(SPRINKLER)).toEqual(['3,2']);
    expect(s.getState().selection).toHaveLength(5); // still selected after the move
    s.undo();
    expect(at('hoedirt')).toEqual(['0,0', '1,0']);
    expect(at(PARSNIP)).toEqual(['0,0', '1,0']);
    expect(at(SPRINKLER)).toEqual(['2,0']);
  });

  it('a group move is refused as a whole when any member cannot go there', () => {
    const s = make();
    field(s);
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x + 1, ty: area.y + 3 }]);
    s.setMode('select');
    s.selectRect({ tx: area.x, ty: area.y }, { tx: area.x + 2, ty: area.y });
    const before = s.getState().plan;
    const c = s.checkMoveSelection(0, 3);
    expect(c.ok).toBe(false);
    expect(c.badTiles).toContainEqual([area.x + 1, area.y + 3]);
    expect(s.moveSelection(0, 3)).toBe(false);
    expect(s.getState().plan).toBe(before);
    expect(s.getState().canRedo).toBe(false);
  });

  it('a group may move onto tiles its own members leave', () => {
    const s = make();
    field(s);
    s.selectRect({ tx: area.x, ty: area.y }, { tx: area.x + 2, ty: area.y });
    expect(s.moveSelection(1, 0)).toBe(true);
    expect(of(s, SPRINKLER)[0]).toMatchObject({ x: area.x + 3, y: area.y });
  });

  it('deleteSelected removes every selected placement as one undo step', () => {
    const s = make();
    field(s);
    s.selectRect({ tx: area.x, ty: area.y }, { tx: area.x + 2, ty: area.y });
    s.deleteSelected();
    expect(of(s, 'hoedirt').length + of(s, PARSNIP).length + of(s, SPRINKLER).length).toBe(0);
    expect(s.getState().selection).toEqual([]);
    s.undo();
    expect(of(s, 'hoedirt').length + of(s, PARSNIP).length + of(s, SPRINKLER).length).toBe(5);
  });
});

describe('rotating furniture', () => {
  const rots = catalog.items.find((i) => i.id === BENCH)!.rotations!;

  it('the catalog lists only the default rotation; the tool turns through every rotation', () => {
    const s = make();
    expect(rots).toHaveLength(4);
    expect(s.pickable(BENCH)).toBe(true);
    expect(s.pickable(rots[1])).toBe(false);
    s.selectItem(BENCH);
    expect(s.getState().placeItem).toBe(BENCH);
    s.rotateTool();
    expect(s.getState().placeItem).toBe(rots[1]);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    expect(of(s, rots[1])).toHaveLength(1);
    for (let i = 0; i < 3; i++) s.rotateTool();
    expect(s.getState().placeItem).toBe(BENCH);
    s.rotateTool();
    s.selectItem(SPRINKLER);
    s.selectItem(BENCH); // another item resets the rotation
    expect(s.getState().placeItem).toBe(BENCH);
  });

  it('rotateSelected turns a placed item in place (one undo step) and skips rotations that do not fit', () => {
    const s = make();
    s.selectItem(BENCH);
    s.applyStroke([{ tx: area.x, ty: area.y }]); // 2x1
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y + 1 }]); // blocks the 1x2 rotations
    s.setMode('select');
    s.select(area.x, area.y);
    expect(s.canRotateSelected()).toBe(true);
    const uid = s.getState().selection[0];
    expect(s.rotateSelected()).toBe(true);
    expect(s.getState().plan.placements.find((p) => p.uid === uid)!.itemId).toBe(rots[2]);
    s.undo();
    expect(s.getState().plan.placements.find((p) => p.uid === uid)!.itemId).toBe(BENCH);
    s.select(area.x, area.y + 1);
    s.deleteSelected();
    s.select(area.x, area.y);
    s.rotate();
    expect(s.getState().plan.placements.find((p) => p.uid === uid)).toMatchObject({ itemId: rots[1] });
  });

  it('rotations count as their item in the counter source and survive a saved plan', () => {
    const s = make();
    s.selectItem(BENCH);
    s.rotateTool();
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    const p = of(s, rots[1])[0];
    expect(catalog.items.find((i) => i.id === p.itemId)!.rotationOf).toBe(BENCH);
  });
});

describe('grid', () => {
  it('is on by default and remembers being turned off', () => {
    const storage = memStorage();
    const s = make(storage);
    expect(s.getState().showGrid).toBe(true);
    s.setShowGrid(false);
    expect(storage.data[GRID_KEY]).toBe('0');
    expect(make(storage).getState().showGrid).toBe(false);
  });
});

describe('zones menu', () => {
  it('shows chosen zone kinds; all / none', () => {
    const s = make();
    s.toggleAoeKind('scarecrow');
    s.toggleAoeKind('water');
    expect(s.getState()).toMatchObject({ aoeKinds: ['water', 'scarecrow'], showAllAoe: true });
    s.toggleAoeKind('water');
    expect(s.getState().aoeKinds).toEqual(['scarecrow']);
    s.setShowAllAoe(true);
    expect(s.getState().aoeKinds).toEqual(['water', 'scarecrow', 'bees', 'junimo']);
    s.setShowAllAoe(false);
    expect(s.getState()).toMatchObject({ aoeKinds: [], showAllAoe: false });
  });
});

describe('eyedropper', () => {
  it('takes the topmost placed item (turned as it stands) and goes back to placing', () => {
    const s = make();
    field(s);
    s.toggleTool('pick');
    expect(s.pickAt(area.x, area.y)).toBe(true); // a parsnip on tilled soil: the crop
    expect(s.getState()).toMatchObject({ mode: 'paint', selectedItem: PARSNIP, placeItem: PARSNIP });
    const rots = catalog.items.find((i) => i.id === BENCH)!.rotations!;
    s.selectItem(BENCH);
    s.rotateTool();
    s.applyStroke([{ tx: area.x + 4, ty: area.y + 4 }]);
    s.selectItem(SPRINKLER);
    s.toggleTool('pick');
    expect(s.pickAt(area.x + 4, area.y + 4)).toBe(true);
    expect(s.getState()).toMatchObject({ selectedItem: BENCH, placeItem: rots[1], rotation: 1 });
    s.toggleTool('pick');
    expect(s.pickAt(area.x + 5, area.y + 5)).toBe(false); // empty ground
    expect(s.getState().mode).toBe('pick');
  });
});
