// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deletePlan, getPlan, listPlans } from '../../src/core/storage/db';
import { encodeHash } from '../../src/core/storage/share';
import { PlanManager, resolveInitial, type Notice } from '../../src/ui/plans';
import { createStore } from '../../src/ui/store';
import { serialize } from '../../src/stardew/plan/model';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const loadMap = async (f: string) => loadFarm(f as 'standard');

let notices: Notice[];
let thumbs: number;
function setup() {
  const store = createStore({ map, catalog, planId: 'cur' });
  const manager = new PlanManager({
    store, catalog, loadMap, notify: (n) => notices.push(n),
    thumbnail: async () => { thumbs++; return new Blob(['x'], { type: 'image/png' }); },
  });
  manager.start();
  return { store, manager };
}

beforeEach(async () => {
  notices = []; thumbs = 0;
  for (const p of await listPlans()) await deletePlan(p.id);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => { vi.useRealTimers(); });

describe('PlanManager', () => {
  it('autosaves 1 s after the last committed change, not before', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(900);
    expect(await getPlan('cur')).toBeUndefined();
    store.applyStroke([{ tx: area.x + 1, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(900);
    expect(await getPlan('cur')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    const rec = await getPlan('cur');
    expect(JSON.parse(rec!.data).placements.filter((p: { itemId: string }) => p.itemId === '(O)645')).toHaveLength(2);
    expect(rec!.thumbnail).toBeDefined();
    manager.dispose();
  });

  it('saves on visibilitychange to hidden and refreshes the thumbnail at most every 10 s', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(thumbs).toBe(1);
    store.applyStroke([{ tx: area.x + 1, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(thumbs).toBe(1);
    store.applyStroke([{ tx: area.x + 2, ty: area.y }]);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse((await getPlan('cur'))!.data).placements.filter((p: { itemId: string }) => p.itemId === '(O)645')).toHaveLength(3);
    manager.dispose();
  });

  it('create keeps the previous plan and resets the undo history', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    await manager.create('beach');
    expect(store.getState().plan.farm).toBe('beach');
    expect(store.getState().canUndo).toBe(false);
    const list = await manager.list();
    expect(list).toHaveLength(2);
    expect(JSON.parse((await getPlan('cur'))!.data).placements.some((p: { itemId: string }) => p.itemId === '(O)645')).toBe(true);
    expect(list.map((p) => p.farm).sort()).toEqual(['beach', 'standard']);
    manager.dispose();
  });

  it('import: always a new plan; dropped ids and version errors are reported', async () => {
    const { store, manager } = setup();
    await manager.saveCurrent();
    const plan = { ...store.getState().committed, placements: [{ uid: 'z', itemId: '(O)nope', x: 1, y: 1 }, ...store.getState().committed.placements] };
    expect(await manager.importText(serialize(plan))).toBe(true);
    expect(store.getState().planId).not.toBe('cur');
    expect(notices.at(-1)!.text).toContain('(O)nope');
    expect(store.getState().plan.placements.some((p) => p.itemId === '(O)nope')).toBe(false);
    expect(await manager.importText(JSON.stringify({ ...plan, version: 9 }))).toBe(false);
    expect(notices.at(-1)).toMatchObject({ kind: 'error' });
    expect(notices.at(-1)!.text).toContain('9');
    expect(await manager.importText('not json')).toBe(false);
    expect(await manager.importHash('#p=garbage')).toBe(false);
    expect((await manager.list()).length).toBe(2);
    manager.dispose();
  });

  it('deleting the open plan opens the newest other one', async () => {
    const { store, manager } = setup();
    await manager.saveCurrent();
    await manager.create('beach');
    const beachId = store.getState().planId;
    await manager.remove(beachId);
    expect(store.getState().planId).toBe('cur');
    expect(await getPlan(beachId)).toBeUndefined();
    await manager.remove('cur');
    expect(store.getState().plan.farm).toBe('standard');
    expect((await manager.list()).length).toBe(1);
    manager.dispose();
  });

  it('rename and duplicate', async () => {
    const { store, manager } = setup();
    await manager.saveCurrent();
    await manager.rename('cur', '  Моя ферма ');
    expect(store.getState().committed.name).toBe('Моя ферма');
    expect((await getPlan('cur'))!.name).toBe('Моя ферма');
    await manager.duplicate('cur');
    const names = (await manager.list()).map((p) => p.name).sort();
    expect(names).toEqual(['Моя ферма', 'Моя ферма (копія)']);
    manager.dispose();
  });
});

describe('resolveInitial', () => {
  const base = { catalog, loadMap, storage: null, fallback: { farm: 'standard' as const, season: 'summer' as const }, hash: '' };

  it('new plan when nothing is stored, newest stored plan otherwise', async () => {
    const fresh = await resolveInitial(base);
    expect(fresh.fresh).toBe(true);
    expect(fresh.plan.season).toBe('summer');
    const { store, manager } = setup();
    await manager.saveCurrent();
    const again = await resolveInitial(base);
    expect(again).toMatchObject({ id: 'cur', fresh: false });
    expect(store.getState().planId).toBe('cur');
    manager.dispose();
  });

  it('a #p= link becomes a new plan; a broken link falls back with an error notice', async () => {
    const { store } = setup();
    const hash = encodeHash(serialize({ ...store.getState().committed, name: 'Link' }));
    const r = await resolveInitial({ ...base, hash });
    expect(r).toMatchObject({ fresh: true });
    expect(r.plan.name).toBe('Link');
    expect(r.id).not.toBe('cur');
    const bad = await resolveInitial({ ...base, hash: '#p=garbage' });
    expect(bad.notice?.kind).toBe('error');
    expect(bad.plan.farm).toBe('standard');
  });
});
