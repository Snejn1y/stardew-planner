// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import * as db from '../../src/core/storage/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeHash } from '../../src/core/storage/share';
import { decodeHash } from '../../src/core/storage/share';
import { PlanManager, resolveInitial, type Notice } from '../../src/ui/plans';
import { createStore } from '../../src/ui/store';
import { serialize } from '../../src/stardew/plan/model';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';

const { deletePlan, getPlan, listPlans } = db;
vi.mock('../../src/core/storage/db', async (orig) => {
  const real = await orig<typeof import('../../src/core/storage/db')>();
  return {
    ...real,
    putPlan: async (p: Parameters<typeof real.putPlan>[0]) => { await ctl.beforePut?.(p); if (ctl.failPut) throw new Error('quota'); return real.putPlan(p); },
    listPlans: async () => { if (ctl.failList) throw new Error('idb dead'); return real.listPlans(); },
  };
});
const ctl: { failPut: boolean; failList: boolean; beforePut?: (p: { data: string }) => Promise<void> } = vi.hoisted(() => ({ failPut: false, failList: false }));

const map = loadFarm('standard');
const area = findOpenArea(map, 6);
const loadMap = async (f: string) => loadFarm(f as 'standard');

let notices: Notice[];
let choice: 'save' | 'go' | 'cancel';
let asked: number;
let thumbs: number;
function setup(gate?: Promise<void>) {
  const store = createStore({ map, catalog, planId: 'cur' });
  const manager = new PlanManager({
    store, catalog, loadMap, notify: (n) => notices.push(n),
    confirmUnsaved: async () => { asked++; return choice; },
    thumbnail: async () => { thumbs++; await gate; return new Blob(['x'], { type: 'image/png' }); },
  });
  manager.start();
  return { store, manager };
}

beforeEach(async () => {
  notices = []; thumbs = 0; choice = 'cancel'; asked = 0;
  ctl.failPut = false; ctl.failList = false; ctl.beforePut = undefined;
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
    await manager.flush(); // waits for the queued save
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

describe('storage failures', () => {
  it('a failed save is not marked saved, shows a persistent notice with a file action, and retries', async () => {
    const { store, manager } = setup();
    ctl.failPut = true;
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(notices.filter((n) => n.kind === 'error')).toHaveLength(1);
    expect(notices[0].action?.label).toBeTruthy();
    await vi.advanceTimersByTimeAsync(5000); // retry fails again: no second notice
    expect(notices).toHaveLength(1);
    ctl.failPut = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(JSON.parse((await getPlan('cur'))!.data).placements.some((p: { itemId: string }) => p.itemId === '(O)645')).toBe(true);
    manager.dispose();
  });

  it('switching is blocked when the flush failed (cancel / export), allowed after "go anyway"', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    ctl.failPut = true;
    choice = 'cancel';
    expect(await manager.create('beach')).toBe(false);
    expect(asked).toBe(1);
    expect(store.getState().planId).toBe('cur');
    expect(store.getState().plan.placements.some((p) => p.itemId === '(O)645')).toBe(true);
    choice = 'go';
    expect(await manager.create('beach')).toBe(true);
    expect(store.getState().plan.farm).toBe('beach');
    manager.dispose();
  });

  it('list and resolveInitial surface a storage error instead of looking empty, and remember nothing', async () => {
    const { manager } = setup();
    ctl.failList = true;
    expect(await manager.list()).toEqual([]);
    expect(notices.at(-1)).toMatchObject({ kind: 'error' });
    const r = await resolveInitial({ catalog, loadMap, storage: null, fallback: { farm: 'standard', season: 'spring' }, hash: '' });
    expect(r).toMatchObject({ storageFailed: true, fresh: true });
    expect(r.notice?.kind).toBe('error');
    manager.dispose();
  });
});

describe('save ordering', () => {
  it('a slow save in flight cannot overwrite a newer one; a deleted plan is not resurrected', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { store, manager } = setup(gate);
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    await vi.advanceTimersByTimeAsync(1000); // timer save starts, stuck on the thumbnail
    store.applyStroke([{ tx: area.x + 1, ty: area.y }]);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    release();
    await vi.advanceTimersByTimeAsync(10);
    await manager.flush();
    const n = JSON.parse((await getPlan('cur'))!.data).placements.filter((p: { itemId: string }) => p.itemId === '(O)645').length;
    expect(n).toBe(2);
    await manager.remove('cur');
    await vi.advanceTimersByTimeAsync(10);
    expect(await getPlan('cur')).toBeUndefined();
    manager.dispose();
  });
});

describe('share link', () => {
  it('has no uids; importing regenerates them; plans get Ukrainian default names', async () => {
    const { store, manager } = setup();
    await manager.saveCurrent();
    expect(store.getState().committed.name).toBe('Standard Farm plan'); // model name; only UI-created plans are renamed
    const url = (await manager.shareLink('cur'))!;
    const payload = decodeHash(url.slice(url.indexOf('#')))!;
    expect(payload).not.toContain('"uid"');
    expect(await manager.importHash(url.slice(url.indexOf('#')))).toBe(true);
    const imported = store.getState().plan;
    expect(imported.placements.length).toBeGreaterThan(0);
    expect(imported.placements.every((p) => p.uid.length > 0)).toBe(true);
    await manager.create('beach');
    expect(store.getState().plan.name).toBe('План: Пляжна ферма');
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

describe('uids without a secure context', () => {
  it('freshPlan and newPlan work when crypto.randomUUID is missing (plain-HTTP LAN origin)', async () => {
    const { freshPlan } = await import('../../src/ui/plans');
    const { newPlan } = await import('../../src/stardew/plan/model');
    const orig = crypto.randomUUID;
    try {
      Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
      const a = freshPlan('standard', map, catalog);
      const b = newPlan('standard', map, catalog);
      const uids = [...a.placements, ...b.placements].map((p) => p.uid);
      expect(uids.length).toBe(2 * map.defaultBuildings.length);
      expect(new Set(uids).size).toBe(uids.length);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: orig, configurable: true });
    }
  });
});

describe('leaving the page (service worker update)', () => {
  it('saves the last edit at once (no autosave delay) and allows the reload without asking', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    expect(await manager.confirmLeave()).toBe(true);
    expect(asked).toBe(0);
    expect(JSON.parse((await getPlan('cur'))!.data).placements.some((p: { itemId: string }) => p.itemId === '(O)645')).toBe(true);
    manager.dispose();
  });

  it('a failed save asks: cancel and "save file" keep the page, "go anyway" allows the reload', async () => {
    const { store, manager } = setup();
    store.selectItem('(O)645');
    store.applyStroke([{ tx: area.x, ty: area.y }]);
    ctl.failPut = true;
    choice = 'cancel';
    expect(await manager.confirmLeave()).toBe(false);
    choice = 'save';
    const exp = vi.spyOn(manager, 'exportFile').mockResolvedValue();
    expect(await manager.confirmLeave()).toBe(false);
    expect(exp).toHaveBeenCalledWith('cur');
    choice = 'go';
    expect(await manager.confirmLeave()).toBe(true);
    expect(asked).toBe(3);
    manager.dispose();
  });
});
