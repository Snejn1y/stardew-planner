import { describe, it, expect } from 'vitest';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore, randomUid, type KeyValueStorage } from '../../src/ui/store';
import { indexPlan, newPlan, type Placement } from '../../src/stardew/plan/model';
import { canPlace } from '../../src/stardew/rules/place';
import { occupantsAt, makeWorld } from '../../src/stardew/rules/world';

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
    const shown = s.getState().plan;
    s.endStroke();
    expect(s.getState().plan).toBe(shown); // committing does not swap in an equal copy
    s.setSeason('summer');
    const summer = s.getState().plan;
    s.setShowAllAoe(true);
    expect(s.getState().plan).toBe(summer); // the season-patched plan is cached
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

  it('selecting an unknown item is ignored (the tool item stays)', () => {
    const s = make();
    const before = s.getState().selectedItem;
    s.selectItem('(O)does-not-exist');
    expect(s.getState().selectedItem).toBe(before);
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

  it('first launch: nothing pinned, nothing pre-filled, no tool item; selecting does not pin', () => {
    const s = make();
    expect(s.getState().favourites).toEqual([]);
    expect(s.getState().selectedItem).toBeNull();
    expect('recents' in s.getState()).toBe(false);
    s.selectItem(SPRINKLER);
    s.selectItem(PATH);
    expect(s.getState().favourites).toEqual([]);
    expect(s.getState().selectedItem).toBe(PATH);
  });

  it('pins keep their order; pin/unpin/move never change the selected item', () => {
    const s = make();
    s.selectItem(PATH);
    for (const id of [SPRINKLER, WELL, SILO]) s.toggleFavourite(id);
    expect(s.getState().favourites).toEqual([SPRINKLER, WELL, SILO]);
    s.moveFavourite(SILO, -1);
    expect(s.getState().favourites).toEqual([SPRINKLER, SILO, WELL]);
    s.moveFavourite(SPRINKLER, -1); // already first
    s.moveFavourite(WELL, 1); // already last
    expect(s.getState().favourites).toEqual([SPRINKLER, SILO, WELL]);
    s.toggleFavourite(SILO);
    expect(s.getState().favourites).toEqual([SPRINKLER, WELL]);
    s.toggleFavourite('(O)does-not-exist');
    s.toggleFavourite('(BLD)Farmhouse');
    expect(s.getState().favourites).toEqual([SPRINKLER, WELL]);
    expect(s.getState().selectedItem).toBe(PATH);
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

  it('pins and the selected item persist in storage', () => {
    const storage = memStorage();
    const s = make(storage);
    s.selectItem('(BC)13');
    s.toggleFavourite(SPRINKLER);
    s.toggleFavourite(WELL);
    s.moveFavourite(WELL, -1);
    expect(JSON.parse(storage.data['sfp.favourites'])).toEqual([WELL, SPRINKLER]);
    const again = make(storage);
    expect(again.getState().selectedItem).toBe('(BC)13');
    expect(again.getState().favourites).toEqual([WELL, SPRINKLER]);
    again.toggleFavourite(WELL);
    expect(again.getState().favourites).toEqual([SPRINKLER]);
  });

  it('without a stored selection the first pin is the tool item', () => {
    expect(make(memStorage({ 'sfp.favourites': JSON.stringify([PATH, WELL]) })).getState().selectedItem).toBe(PATH);
    expect(make(memStorage({ 'sfp.favourites': JSON.stringify([PATH]), 'sfp.selected': '(O)gone' })).getState().selectedItem).toBe(PATH);
  });

  it('old stored recents are ignored (never auto-pinned); broken or unknown pins fall back gracefully', () => {
    const s = make(memStorage({ 'sfp.recents': JSON.stringify([SPRINKLER, PATH]), 'sfp.favourites': JSON.stringify(['(O)gone', WELL]) }));
    expect(s.getState().favourites).toEqual([WELL]);
    expect(make(memStorage({ 'sfp.favourites': '{nope' })).getState().favourites).toEqual([]);
  });

  it('erase: a tap removes the topmost placement, a drag everything on its tiles; one group per stroke', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.erase([{ tx: area.x, ty: area.y }]);
    expect(count(s, SPRINKLER)).toBe(0);
    expect(count(s, PATH)).toBe(2); // a tap leaves the path under the sprinkler
    s.undo();
    s.erase([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    expect(count(s, SPRINKLER)).toBe(0);
    expect(count(s, PATH)).toBe(0);
    s.undo();
    expect(count(s, SPRINKLER)).toBe(1);
    expect(count(s, PATH)).toBe(2);
  });

  it('tapping a building with the eraser removes only the building, not the ground under it', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x + 1, ty: area.y + 1 }]);
    s.selectItem(SILO);
    s.applyStroke([{ tx: area.x, ty: area.y }]); // the Silo allows flooring underneath
    expect(count(s, PATH)).toBe(1);
    s.erase([{ tx: area.x + 1, ty: area.y + 1 }]);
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
    expect(s.getState().selection).toEqual([well.uid]);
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
    expect(s.getState().selection).toHaveLength(1);
    s.deleteSelected();
    expect(count(s, SPRINKLER)).toBe(0);
    expect(s.getState().selection).toEqual([]);
    s.undo();
    expect(count(s, SPRINKLER)).toBe(1);
    s.select(area.x + 5, area.y + 5);
    expect(s.getState().selection).toEqual([]);
  });

  it('switching season keeps the plan; opening another plan replaces it and its history', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    const before = s.getState().plan.placements;
    s.setSeason('winter');
    expect(s.getState().plan.season).toBe('winter');
    expect(s.getState().plan.placements).toEqual(before);
    expect(s.getState().canUndo).toBe(true);
    const beach = loadFarm('beach');
    s.openPlan('other', { ...newPlan('beach', beach, catalog, () => 'x'), season: 'winter' }, beach);
    const st = s.getState();
    expect(st.plan.farm).toBe('beach');
    expect(st.plan.season).toBe('winter');
    expect(st.map).toBe(beach);
    expect(st.canUndo).toBe(false);
    expect(st.planId).toBe('other');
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

  it('undo during a stroke kills it: later tiles of that stroke add nothing to history', () => {
    const s = make();
    s.selectItem(PATH);
    s.applyStroke([{ tx: area.x, ty: area.y + 4 }]); // one committed step
    s.beginStroke();
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }]);
    s.undo(); // drops the stroke's work, then undoes the committed step
    expect(count(s, PATH)).toBe(0);
    s.applyStroke([{ tx: area.x + 2, ty: area.y }]);
    s.erase([{ tx: area.x + 2, ty: area.y }]);
    expect(count(s, PATH)).toBe(0);
    s.endStroke();
    expect(count(s, PATH)).toBe(0);
    expect(s.getState().canUndo).toBe(false);
    s.redo();
    expect(count(s, PATH)).toBe(1); // the redo stack still holds the committed step, nothing from the dead stroke
    expect(s.getState().canRedo).toBe(false);
    // The next stroke works normally.
    s.beginStroke();
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.endStroke();
    expect(count(s, PATH)).toBe(2);
  });

  it('highlighting a placement (warnings list) keeps the mode and the selected item; the next stroke clears it', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.setMode('rect');
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    const uid = s.getState().plan.placements.find((p) => p.itemId === SPRINKLER)!.uid;
    s.setSelection(uid);
    expect(s.getState()).toMatchObject({ mode: 'rect', selectedItem: SPRINKLER, selection: [uid] });
    s.beginStroke();
    expect(s.getState().selection).toEqual([]);
    s.endStroke();
  });

  it('pan from select keeps the selection; turning select or eraser off restores the last placing mode', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x, ty: area.y }]);
    s.setMode('rect');
    s.toggleTool('select');
    s.select(area.x, area.y);
    const sel = s.getState().selection;
    expect(sel).not.toBeNull();
    s.togglePan();
    expect(s.getState().selection).toBe(sel);
    s.togglePan();
    expect(s.getState()).toMatchObject({ mode: 'select', selection: sel });
    s.toggleTool('select');
    expect(s.getState().mode).toBe('rect');
    s.toggleTool('erase');
    s.toggleTool('erase');
    expect(s.getState().mode).toBe('rect');
    s.setMode('paint');
    s.toggleTool('erase');
    s.selectItem(PATH);
    expect(s.getState().mode).toBe('paint');
  });

  it('the live stroke context answers like a freshly built one', () => {
    const s = make();
    s.selectItem('hoedirt');
    s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y + 1 }, { tx: area.x + 4, ty: area.y + 4 }]);
    s.selectItem(WELL);
    s.beginStroke();
    s.applyStroke([{ tx: area.x, ty: area.y }]); // replaces two hoedirt tiles
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x + 3, ty: area.y }, { tx: area.x + 4, ty: area.y + 4 }]);
    s.erase([{ tx: area.x + 3, ty: area.y }]);
    const live = s.context();
    const plan = s.getState().plan;
    const fresh = { map, catalog, plan, index: indexPlan(plan, catalog) };
    const wl = makeWorld(live), wf = makeWorld(fresh);
    for (let y = area.y - 1; y < area.y + 7; y++) {
      for (let x = area.x - 1; x < area.x + 7; x++) {
        for (const layer of ['main', 'ground'] as const) expect(live.index.at(layer, x, y)?.uid).toBe(fresh.index.at(layer, x, y)?.uid);
        expect(occupantsAt(wl, x, y).map((o) => o.p.uid)).toEqual(occupantsAt(wf, x, y).map((o) => o.p.uid));
        for (const id of [SPRINKLER, 'hoedirt', WELL]) expect(canPlace(live, id, x, y)).toEqual(canPlace(fresh, id, x, y));
      }
    }
    for (const id of [SPRINKLER, 'hoedirt', WELL]) expect(live.index.byItem(id).map((p) => p.uid)).toEqual(fresh.index.byItem(id).map((p) => p.uid));
    s.endStroke();
  });

  /** A store whose plan holds 5000 sprinklers outside the 40x40 rect (10..49, 15..54); tiles = that rect. */
  const bigPlan = () => {
    const base = createStore({ map, catalog, uid: () => `b${seq++}` }).getState().plan;
    const filler: Placement[] = [];
    for (let i = 0; filler.length < 5000; i++) {
      const x = i % map.width, y = Math.floor(i / map.width) % map.height;
      if (x >= 10 && x < 50 && y >= 15 && y < 55) continue;
      filler.push({ uid: `f${i}`, itemId: SPRINKLER, x, y });
    }
    const s = createStore({ map, catalog, uid: () => `u${seq++}`, plan: { ...base, placements: [...base.placements, ...filler] } });
    const tiles = [];
    for (let y = 15; y < 55; y++) for (let x = 10; x < 50; x++) tiles.push({ tx: x, ty: y });
    return { s, tiles };
  };

  it('a 40x40 rect of hoedirt on a plan with 5000 placements completes quickly (no per-tile rescan of the plan)', () => {
    const { s, tiles } = bigPlan();
    s.selectItem('hoedirt');
    s.setMode('rect');
    s.check('hoedirt', 0, 0); // warm the committed context (built once per plan)
    const t0 = performance.now();
    s.beginStroke();
    s.applyStroke(tiles);
    s.endStroke();
    const ms = performance.now() - t0;
    expect(count(s, 'hoedirt')).toBeGreaterThan(500);
    // Generous absolute bound (a slow 2-core CI runner): a per-tile rescan of all placements would take many seconds.
    expect(ms).toBeLessThan(2000);
  });

  it('rect preview: checking every tile of a 40x40 rect does not scale with the plan size (5000 placements vs none)', () => {
    const { s, tiles } = bigPlan();
    const empty = createStore({ map, catalog, uid: () => `e${seq++}` });
    const time = (st: typeof s) => {
      st.check(WELL, 0, 0); // warm the context (built once per plan)
      let ok = 0;
      const t0 = performance.now();
      for (let i = 0; i < 3; i++) for (const t of tiles) if (st.check(WELL, t.tx, t.ty).ok) ok++;
      return { ms: performance.now() - t0, ok };
    };
    time(empty); // JIT warm-up
    const base = time(empty), big = time(s);
    expect(big.ok).toBeGreaterThan(0);
    // Before the World cache every check rescanned all placements: ~25x slower on the big plan.
    expect(big.ms).toBeLessThan(base.ms * 3 + 20);
    expect(big.ms).toBeLessThan(1000);
  });
});

describe('movableOnly items in the store', () => {
  const FH = '(BLD)Farmhouse';
  const fhOf = (s: ReturnType<typeof make>) => s.getState().plan.placements.find((p) => p.itemId === FH)!;

  it('cannot be selected as the tool item and are dropped from stored pins and selection', () => {
    const storage = memStorage({ 'sfp.selected': FH, 'sfp.favourites': JSON.stringify(['(BLD)Greenhouse', PATH]) });
    const s = make(storage);
    expect(s.getState().favourites).toEqual([PATH]);
    expect(s.getState().selectedItem).toBe(PATH);
    s.selectItem(FH);
    expect(s.getState().selectedItem).toBe(PATH);
  });

  it('erase skips them (the ground under them can still be erased); deleteSelected leaves them', () => {
    const s = make();
    const fh = fhOf(s);
    s.setMode('erase');
    s.erase([{ tx: fh.x + 1, ty: fh.y + 1 }]);
    expect(fhOf(s)).toBeDefined();
    expect(s.erasableAt(fh.x + 1, fh.y + 1)).toBeUndefined();
    s.setMode('select');
    s.select(fh.x + 1, fh.y + 1);
    expect(s.getState().selection).toEqual([fh.uid]);
    s.deleteSelected();
    expect(fhOf(s)).toBeDefined();
    expect(s.getState().canUndo).toBe(false);
  });

  it('can still be moved', () => {
    const s = make();
    const fh = fhOf(s);
    s.setMode('select');
    s.select(fh.x + 1, fh.y + 1);
    expect(s.moveSelected(fh.x - 1, fh.y)).toBe(true);
    expect(fhOf(s).x).toBe(fh.x - 1);
  });
});

describe('applyStroke reports refused tiles (red flash / reason feedback)', () => {
  it('returns what was placed, the refused tiles and the highest-priority reason', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    expect(s.applyStroke([{ tx: area.x, ty: area.y }])).toEqual({ placed: 1, refused: [], reason: undefined });
    const r = s.applyStroke([{ tx: area.x, ty: area.y }, { tx: area.x + 1, ty: area.y }, { tx: -1, ty: 0 }]);
    expect(r.placed).toBe(1);
    expect(r.refused).toEqual([[area.x, area.y], [-1, 0]]);
    expect(r.reason).toBe('outOfBounds'); // outOfBounds outranks occupied
  });

  it('a refused building reports its failing tiles; a dead stroke reports nothing', () => {
    const s = make();
    s.selectItem(SPRINKLER);
    s.applyStroke([{ tx: area.x + 1, ty: area.y + 1 }]);
    s.selectItem(WELL);
    const r = s.applyStroke([{ tx: area.x, ty: area.y }]);
    expect(r).toMatchObject({ placed: 0, reason: 'occupied' });
    expect(r.refused).toContainEqual([area.x + 1, area.y + 1]);
    s.beginStroke();
    s.undo();
    expect(s.applyStroke([{ tx: area.x, ty: area.y }])).toEqual({ placed: 0, refused: [], reason: undefined });
    s.endStroke();
  });
});
