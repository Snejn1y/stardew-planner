import { describe, it, expect } from 'vitest';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore, DEFAULT_RECENTS, randomUid, type KeyValueStorage } from '../../src/ui/store';

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const SPRINKLER = '(O)645';
const PATH = '(FL)6';
const WELL = '(BLD)Well';
const SILO = '(BLD)Silo';

function memStorage(init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

let seq = 0;
const make = (storage = memStorage()) => createStore({ map, catalog, storage, uid: () => `u${seq++}` });
const count = (s: ReturnType<typeof make>, itemId: string) => s.getState().plan.placements.filter((p) => p.itemId === itemId).length;

describe('store', () => {
  it('applyStroke with 3 valid + 1 occupied tile adds 3, one undo removes all 3', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    expect(count(s, SPRINKLER)).toBe(1);
    s.applyStroke([
      { tx: area.x + 1, ty: area.y }, { tx: area.x + 2, ty: area.y }, { tx: area.x, ty: area.y }, { tx: area.x + 3, ty: area.y },
    ]);
    expect(count(s, SPRINKLER)).toBe(4);
    s.undo();
    expect(count(s, SPRINKLER)).toBe(1);
    s.redo();
    expect(count(s, SPRINKLER)).toBe(4);
  });

  it('a stroke spread over several batches is one history group', () => {
    const s = make();
    s.selectItem(PATH);
    s.beginStroke();
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.applyStroke([{ tx: area.x + 1, ty: area.y }, { tx: area.x + 2, ty: area.y }]);
    s.endStroke();
    expect(count(s, PATH)).toBe(3);
    s.undo();
    expect(count(s, PATH)).toBe(0);
  });

  it('a cancelled stroke leaves the plan and history untouched', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x, ty: area.y + 3 }]);
    s.beginStroke();
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    expect(count(s, PATH)).toBe(3);
    s.cancelStroke();
    expect(count(s, PATH)).toBe(1);
    expect(s.getState().canRedo).toBe(false);
    s.undo();
    expect(count(s, PATH)).toBe(0);
  });

  it('a multi-tile item skips tiles it already covers within the same stroke', () => {
    const s = make();
    s.selectItem(WELL);
    const tiles = [];
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 6; dx++) tiles.push({ tx: area.x + dx, ty: area.y + dy });
    s.applyStroke(tiles);
    // Two wells side by side: (x, y) and (x + 3, y); every other tile was covered by one of them.
    expect(s.getState().plan.placements.filter((p) => p.itemId === WELL).map((p) => [p.x, p.y]))
      .toEqual([[area.x, area.y], [area.x + 3, area.y]]);
  });

  it('placing applies the placements the game replaces, in the same group', () => {
    const s = make();
    s.selectItem('hoedirt');
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    s.selectItem(WELL);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    expect(count(s, 'hoedirt')).toBe(0);
    expect(count(s, WELL)).toBe(1);
    s.undo();
    expect(count(s, 'hoedirt')).toBe(2);
    expect(count(s, WELL)).toBe(0);
  });

  it('an unknown selected item places nothing and does not throw', () => {
    const s = make();
    s.selectItem('(O)does-not-exist');
    expect(() => s.applyStroke([{ tx: area.x, ty: area.y }])).not.toThrow();
    expect(s.getState().plan.placements).toHaveLength(map.defaultBuildings.length);
  });

  it('togglePan twice restores previous mode and selected item', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.setMode('rect');
    s.togglePan();
    expect(s.getState().mode).toBe('pan');
    expect(s.getState().selectedItem).toBe(SPRINKLER);
    s.togglePan();
    expect(s.getState().mode).toBe('rect');
    expect(s.getState().selectedItem).toBe(SPRINKLER);
    s.setMode('erase');
    s.togglePan();
    s.togglePan();
    expect(s.getState().mode).toBe('erase');
    expect(s.getState().selectedItem).toBe(SPRINKLER);
  });

  it('selectItem pushes to recents, max 8', () => {
    const s = make();
    expect(s.getState().recents).toEqual(DEFAULT_RECENTS);
    const extra = ['(BC)13', '(BC)15', '(BC)16'];
    for (const id of extra) s.selectItem(id);
    const r = s.getState().recents;
    expect(r).toHaveLength(8);
    expect(r.slice(0, 3)).toEqual([...extra].reverse());
    expect(r.slice(3)).toEqual(DEFAULT_RECENTS.slice(0, 5));
    s.selectItem(DEFAULT_RECENTS[2]);
    expect(s.getState().recents[0]).toBe(DEFAULT_RECENTS[2]);
    expect(new Set(s.getState().recents).size).toBe(8);
  });

  it('first-launch recents are the brief defaults and the first one is selected', () => {
    expect(DEFAULT_RECENTS).toEqual(['(O)645', '(O)621', '(BC)8', 'hoedirt', '(FL)6', 'fence:322', '(BC)10', '(BC)12']);
    for (const id of DEFAULT_RECENTS) expect(catalog.items.some((i) => i.id === id)).toBe(true);
    expect(make().getState().selectedItem).toBe('(O)645');
  });

  it('placing, erasing, selecting and undoing never change the selected item', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.setMode('erase');
    s.erase([{ tx: area.x, ty: area.y }]);
    s.undo();
    s.setMode('select');
    s.select(area.x, area.y);
    s.deleteSelected();
    s.redo();
    expect(s.getState().selectedItem).toBe(SPRINKLER);
  });

  it('recents and favourites persist in storage', () => {
    const storage = memStorage();
    const s = make(storage);
    s.selectItem('(BC)13');
    s.toggleFavourite('(BC)13');
    s.toggleFavourite(WELL);
    expect(JSON.parse(storage.data['sfp.recents'])[0]).toBe('(BC)13');
    expect(JSON.parse(storage.data['sfp.favourites'])).toEqual(['(BC)13', WELL]);
    const again = make(storage);
    expect(again.getState().recents[0]).toBe('(BC)13');
    expect(again.getState().selectedItem).toBe('(BC)13');
    expect(again.getState().favourites).toEqual(['(BC)13', WELL]);
    again.toggleFavourite('(BC)13');
    expect(again.getState().favourites).toEqual([WELL]);
  });

  it('broken or unknown stored recents fall back gracefully', () => {
    const s = make(memStorage({ 'sfp.recents': '{nope', 'sfp.favourites': JSON.stringify(['(O)gone', WELL]) }));
    expect(s.getState().recents).toEqual(DEFAULT_RECENTS);
    expect(s.getState().favourites).toEqual([WELL]);
  });

  it('erase removes the topmost placement per tile, one group per stroke', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.erase([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    expect(count(s, SPRINKLER)).toBe(0);
    expect(count(s, PATH)).toBe(1); // the path under the sprinkler stays
    s.undo();
    expect(count(s, SPRINKLER)).toBe(1);
    expect(count(s, PATH)).toBe(2);
  });

  it('erasing across a building removes only the building, not the ground under it', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x + 1, ty: area.y + 1 }]);
    s.selectItem(SILO);
    s.applyStroke([{ tx: area.x, ty: area.y }]); // the Silo allows flooring underneath
    expect(count(s, PATH)).toBe(1);
    s.erase([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y + 1 }]);
    expect(count(s, SILO)).toBe(0);
    expect(count(s, PATH)).toBe(1);
  });

  it('select picks the topmost placement; moving validates with ignoreUid and snaps back when invalid', () => {
    const s = make();
    s.selectItem(WELL);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x + 4, ty: area.y }]);
    s.select(area.x + 1, area.y + 1);
    const well = s.getState().plan.placements.find((p) => p.itemId === WELL)!;
    expect(s.getState().selection).toBe(well.uid);
    // Overlapping its own old footprint is fine.
    expect(s.moveSelected(area.x, area.y + 1)).toBe(true);
    expect(s.getState().plan.placements.find((p) => p.uid === well.uid)).toMatchObject({ x: area.x, y: area.y + 1 });
    // Onto the sprinkler: refused, stays where it was.
    expect(s.moveSelected(area.x + 2, area.y)).toBe(false);
    expect(s.getState().plan.placements.find((p) => p.uid === well.uid)).toMatchObject({ x: area.x, y: area.y + 1 });
    s.undo();
    expect(s.getState().plan.placements.find((p) => p.uid === well.uid)).toMatchObject({ x: area.x, y: area.y });
  });

  it('moving a building removes what the game replaces under it', () => {
    const s = make();
    s.selectItem('hoedirt');
    s.applyStroke([{ tx: area.x + 3, ty: area.y + 3 }]);
    s.selectItem(WELL);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.select(area.x, area.y);
    expect(s.moveSelected(area.x + 3, area.y + 3)).toBe(true);
    expect(count(s, 'hoedirt')).toBe(0);
    s.undo();
    expect(count(s, 'hoedirt')).toBe(1);
  });

  it('tapping empty ground clears the selection; deleteSelected is one undo step', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.select(area.x, area.y);
    expect(s.getState().selection).not.toBeNull();
    s.deleteSelected();
    expect(count(s, SPRINKLER)).toBe(0);
    expect(s.getState().selection).toBeNull();
    s.undo();
    expect(count(s, SPRINKLER)).toBe(1);
    s.select(area.x + 5, area.y + 5);
    expect(s.getState().selection).toBeNull();
  });

  it('switching season keeps the plan; a new plan for another farm replaces it and its history', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    const before = s.getState().plan.placements;
    s.setSeason('winter');
    expect(s.getState().plan.season).toBe('winter');
    expect(s.getState().plan.placements).toEqual(before);
    expect(s.getState().canUndo).toBe(true);
    const beach = loadFarm('beach');
    s.newPlan('beach', beach);
    const st = s.getState();
    expect(st.plan.farm).toBe('beach');
    expect(st.plan.season).toBe('winter');
    expect(st.map).toBe(beach);
    expect(st.canUndo).toBe(false);
    expect(st.selectedItem).toBe(SPRINKLER);
  });

  it('warnings follow the plan', () => {
    const s = make();
    s.selectItem('(BLD)Gold Clock');
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.applyStroke([{ tx: area.x, ty: area.y + 3 }]);
    expect(s.getState().warnings.some((w) => w.kind === 'onePerFarm')).toBe(true);
    s.undo();
    expect(s.getState().warnings.some((w) => w.kind === 'onePerFarm')).toBe(false);
  });

  it('randomUid works without crypto.randomUUID', () => {
    const orig = crypto.randomUUID;
    try {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
      const a = randomUid(), b = randomUid();
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a).not.toBe(b);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: orig, configurable: true });
    }
  });
});
