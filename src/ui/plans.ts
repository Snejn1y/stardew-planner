/**
 * Stored plans: autosave of the current plan, and open / create / import / duplicate / rename / delete / export / share.
 * Storage failures (private mode, quota) never break editing; they are logged and the plan stays in memory.
 */
import { deletePlan, getPlan, listPlans, putPlan, type StoredPlan } from '../core/storage/db';
import { decodeHash, encodeHash, toFile } from '../core/storage/share';
import { randomUid } from '../core/uid';
import type { Catalog, FarmMap, FarmTypeId } from '../stardew/data/types';
import { deserialize, newPlan, serialize, type Plan } from '../stardew/plan/model';
import type { PlannerStore } from './store';
import { FARM_NAMES, T } from './text';

export const CURRENT_PLAN_KEY = 'sfp.currentPlan';
export const SAVE_DELAY_MS = 1000;
export const THUMB_EVERY_MS = 10_000;
export const THUMB_WIDTH = 256;
export const RETRY_MS = 5000;

export interface Notice { kind: 'info' | 'error'; text: string; action?: { label: string; run(): void } }
export type UnsavedChoice = 'save' | 'go' | 'cancel';
export type PlanSummary = Omit<StoredPlan, 'data'> & { farm?: string };

export interface PlanManagerDeps {
  store: PlannerStore;
  catalog: Catalog;
  loadMap(farm: FarmTypeId): Promise<FarmMap>;
  /** PNG of the current farm, or undefined when the scene is not available. */
  thumbnail(maxW: number): Promise<Blob | undefined>;
  notify(n: Notice): void;
  /** Asked when the current plan could not be saved and the user is about to leave it. */
  confirmUnsaved(): Promise<UnsavedChoice>;
  /** Where the current plan id is remembered (localStorage); null when unavailable. */
  storage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null;
  now?: () => number;
}

/** Ukrainian text for a deserialize error. */
export function importErrorText(error: string): string {
  const v = /^Unsupported plan version: (.*)$/.exec(error);
  if (v) return `${T.importFailed} ${T.importVersion(v[1])}`;
  return `${T.importFailed} ${T.importBroken}`;
}

export function droppedText(ids: string[]): string {
  return T.importDropped(ids.join(', '));
}

/** A new plan for `farm` with a Ukrainian default name. */
export function freshPlan(farm: FarmTypeId, map: FarmMap, catalog: Catalog, season?: Plan['season']): Plan {
  return { ...newPlan(farm, map, catalog, randomUid), name: T.defaultName(FARM_NAMES[farm]), ...(season ? { season } : {}) };
}

const named = (plan: Plan): Plan => (plan.name.trim() ? plan : { ...plan, name: T.defaultName(FARM_NAMES[plan.farm]) });

function parseObject(data: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(data);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Share links carry placements without uids; give each one a fresh uid (anything unparseable is returned as is). */
export function fillUids(data: string): string {
  const o = parseObject(data);
  if (!o || !Array.isArray(o.placements)) return data;
  return JSON.stringify({
    ...o,
    placements: o.placements.map((p: unknown) => (typeof p === 'object' && p !== null && !('uid' in p) ? { uid: newId(), ...p } : p)),
  });
}

/** The payload of a share link: the plan without placement uids (shorter). */
export function linkPayload(data: string): string {
  const o = parseObject(data);
  if (!o || !Array.isArray(o.placements)) return data;
  return JSON.stringify({
    ...o,
    placements: o.placements.map((p: unknown) => {
      if (typeof p !== 'object' || p === null) return p;
      const { uid: _uid, ...rest } = p as Record<string, unknown>;
      return rest;
    }),
  });
}

export const LONG_LINK = 8000;

const newId = (): string => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('');

export class PlanManager {
  private readonly d: PlanManagerDeps;
  private readonly now: () => number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The committed plan that is already stored; null after a failed save (so the next flush retries). */
  private saved: Plan | null;
  /** The last save of the current plan failed. */
  private failed = false;
  private failNotified = false;
  private thumb: { id: string; blob: Blob | undefined; at: number } = { id: '', blob: undefined, at: -Infinity };
  private switching: Promise<unknown> = Promise.resolve();
  /** All storage writes run one after another, in the order they were requested. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly deleted = new Set<string>();
  private unsubscribe: (() => void) | undefined;
  private readonly onHidden = () => { if (document.visibilityState === 'hidden') void this.flush(false); };

  constructor(deps: PlanManagerDeps) {
    this.d = deps;
    this.now = deps.now ?? Date.now;
    this.saved = deps.store.getState().committed;
  }

  /** Start autosaving (committed changes after 1 s, and when the page is hidden). */
  start(opts: { remember?: boolean } = {}): void {
    this.dispose();
    this.unsubscribe = this.d.store.subscribe(() => {
      if (this.d.store.getState().committed !== this.saved) this.schedule(SAVE_DELAY_MS);
    });
    document.addEventListener('visibilitychange', this.onHidden);
    if (opts.remember !== false) this.remember(this.d.store.getState().planId);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.onHidden);
  }

  private remember(id: string): void {
    try { this.d.storage?.setItem(CURRENT_PLAN_KEY, id); } catch { /* blocked storage */ }
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(true); }, ms);
  }

  private enqueue<R>(fn: () => Promise<R>): Promise<R> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /**
   * Save the current plan now if it changed; false when it could not be stored (a notice says so and a retry is scheduled).
   * `withThumb`: refresh the thumbnail (at most every 10 s).
   */
  async flush(withThumb = true): Promise<boolean> {
    clearTimeout(this.timer);
    const plan = this.d.store.getState().committed;
    if (plan === this.saved) { await this.queue; return !this.failed; }
    const ok = await this.saveCurrent(withThumb);
    if (!ok) this.schedule(RETRY_MS);
    return ok;
  }

  /** Make sure the current plan exists in storage (first launch, a new or imported plan). */
  async saveCurrent(withThumb = true): Promise<boolean> {
    const st = this.d.store.getState();
    const plan = st.committed;
    this.saved = plan;
    const ok = await this.save(st.planId, plan, withThumb);
    if (!ok && this.saved === plan) this.saved = null;
    return ok;
  }

  private save(id: string, plan: Plan, withThumb: boolean): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.deleted.has(id)) return true;
      if (this.thumb.id !== id) this.thumb = { id, blob: undefined, at: -Infinity };
      const t = this.thumb;
      if (withThumb && this.now() - t.at >= THUMB_EVERY_MS) {
        t.at = this.now();
        try { t.blob = (await this.d.thumbnail(THUMB_WIDTH)) ?? t.blob; } catch { /* keep the old thumbnail */ }
      }
      const rec: StoredPlan = { id, name: plan.name, updatedAt: this.now(), data: serialize(plan), ...(t.blob ? { thumbnail: t.blob } : {}) };
      let ok = true;
      try {
        await putPlan(rec);
      } catch {
        try { await putPlan({ id, name: rec.name, updatedAt: rec.updatedAt, data: rec.data }); } catch (e) { console.warn('Autosave failed', e); ok = false; }
      }
      if (this.deleted.has(id)) { await deletePlan(id).catch(() => undefined); return true; }
      if (id === this.d.store.getState().planId) this.failed = !ok;
      if (ok) this.failNotified = false;
      else if (!this.failNotified) {
        this.failNotified = true;
        this.d.notify({ kind: 'error', text: T.saveFailed, action: { label: T.saveAsFile, run: () => { void this.exportFile(id); } } });
      }
      return ok;
    });
  }

  /**
   * Before leaving the current plan (switching plans, or reloading for an app update): save it now; when that fails the
   * user chooses (save a file / go anyway / cancel). True when it is safe to leave.
   */
  async confirmLeave(withThumb = false): Promise<boolean> {
    if (await this.flush(withThumb)) return true;
    const choice = await this.d.confirmUnsaved();
    if (choice === 'save') { await this.exportFile(this.d.store.getState().planId); return false; }
    return choice === 'go';
  }

  // --- opening and creating ------------------------------------------------

  /**
   * Show a plan under `id`: the previous plan is saved first (when that fails the user chooses); the undo history starts over.
   * False when the switch did not happen.
   */
  private async show(id: string, plan: Plan): Promise<boolean> {
    const map = await this.d.loadMap(plan.farm);
    if (!(await this.confirmLeave(true))) return false;
    clearTimeout(this.timer);
    this.d.store.openPlan(id, plan, map);
    this.saved = this.d.store.getState().committed;
    this.failed = false;
    this.failNotified = false;
    this.thumb = { id, blob: undefined, at: -Infinity };
    this.remember(id);
    return true;
  }

  /** Run plan-switching operations one after another. */
  private serial<R>(fn: () => Promise<R>): Promise<R> {
    const next = this.switching.then(fn, fn);
    this.switching = next.catch(() => undefined);
    return next;
  }

  /** Stored plans, newest first, with the farm read from each plan's data. A storage error shows a notice and gives []. */
  async list(): Promise<PlanSummary[]> {
    try {
      const all = await listPlans();
      return await Promise.all(all.map(async (p) => {
        const rec = await getPlan(p.id).catch(() => undefined);
        const farm = parseObject(rec?.data ?? '')?.farm;
        return typeof farm === 'string' ? { ...p, farm } : p;
      }));
    } catch (e) {
      console.warn('Listing plans failed', e);
      this.d.notify({ kind: 'error', text: T.storageReadFailed });
      return [];
    }
  }

  /** Open a stored plan. False when it is missing, unreadable or the switch was cancelled. */
  open(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (id === this.d.store.getState().planId) return true;
      const rec = await getPlan(id).catch(() => undefined);
      const r = rec ? deserialize(rec.data, this.d.catalog) : null;
      if (!r?.plan) { this.d.notify({ kind: 'error', text: T.openFailed }); return false; }
      if (!(await this.show(id, r.plan))) return false;
      if (r.dropped.length) this.d.notify({ kind: 'info', text: droppedText(r.dropped) });
      return true;
    });
  }

  /** A new stored plan for `farm`; it is saved at once, the previous plan stays in the list. True when it was opened. */
  create(farm: FarmTypeId): Promise<boolean> {
    return this.serial(async () => {
      const map = await this.d.loadMap(farm);
      return this.add(freshPlan(farm, map, this.d.catalog, this.d.store.getState().committed.season));
    });
  }

  private async add(plan: Plan): Promise<boolean> {
    if (!(await this.show(newId(), plan))) return false;
    await this.saveCurrent();
    return true;
  }

  /** Import a plan file or link payload as a new plan. Never throws; true when a plan was opened. */
  importText(text: string): Promise<boolean> {
    return this.serial(async () => {
      const r = deserialize(text, this.d.catalog);
      if (!r.plan) { this.d.notify({ kind: 'error', text: importErrorText(r.error ?? '') }); return false; }
      const plan = named(r.plan);
      try {
        if (!(await this.add(plan))) return false;
      } catch (e) {
        console.error(e);
        this.d.notify({ kind: 'error', text: `${T.importFailed} ${T.importBroken}` });
        return false;
      }
      if (r.dropped.length) this.d.notify({ kind: 'info', text: droppedText(r.dropped) });
      else if (!this.failNotified) this.d.notify({ kind: 'info', text: T.imported(plan.name) });
      return true;
    });
  }

  importHash(hash: string): Promise<boolean> {
    const data = decodeHash(hash);
    if (data === null) {
      this.d.notify({ kind: 'error', text: `${T.importFailed} ${T.linkBroken}` });
      return Promise.resolve(false);
    }
    return this.importText(fillUids(data));
  }

  // --- per-plan actions ----------------------------------------------------

  /** The record of a plan; the open plan comes from memory (it is right even when storage is failing). */
  private async record(id: string): Promise<StoredPlan | undefined> {
    const st = this.d.store.getState();
    if (id === st.planId) return { id, name: st.committed.name, updatedAt: this.now(), data: serialize(st.committed) };
    return getPlan(id);
  }

  async duplicate(id: string): Promise<void> {
    const rec = await this.record(id);
    const o = rec && parseObject(rec.data);
    if (!rec || !o) { this.d.notify({ kind: 'error', text: T.openFailed }); return; }
    const name = T.copyName(rec.name);
    const copy: StoredPlan = { ...rec, id: newId(), name, data: JSON.stringify({ ...o, name }), updatedAt: this.now() };
    await this.enqueue(() => putPlan(copy));
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = name.trim();
    if (!clean) return;
    if (id === this.d.store.getState().planId) {
      this.d.store.setName(clean);
      await this.flush(false);
      return;
    }
    const rec = await getPlan(id);
    if (!rec) return;
    const o = parseObject(rec.data);
    await this.enqueue(() => putPlan({ ...rec, name: clean, data: o ? JSON.stringify({ ...o, name: clean }) : rec.data }));
  }

  /** Delete a plan. Deleting the open one switches to the newest other plan, or a new Standard plan. */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const wasCurrent = id === this.d.store.getState().planId;
      if (wasCurrent) { clearTimeout(this.timer); this.saved = this.d.store.getState().committed; this.failed = false; }
      this.deleted.add(id);
      try {
        await this.enqueue(() => deletePlan(id));
      } catch (e) {
        this.deleted.delete(id);
        throw e;
      }
      if (!wasCurrent) return;
      for (const p of await this.list()) {
        const rec = await getPlan(p.id).catch(() => undefined);
        const r = rec ? deserialize(rec.data, this.d.catalog) : null;
        if (r?.plan && (await this.show(p.id, r.plan))) return;
      }
      const map = await this.d.loadMap('standard');
      await this.add(freshPlan('standard', map, this.d.catalog));
    });
  }

  /** Offer the plan as a .json download (an <a download> blob link; iPad Safari shows its share sheet). */
  async exportFile(id: string): Promise<void> {
    const rec = await this.record(id);
    if (!rec) return;
    const safe = rec.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'plan';
    const url = URL.createObjectURL(toFile(`${safe}.json`, rec.data));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safe}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  /** Link that opens a copy of the plan on screen (as it is now, saved or not). */
  currentLink(): string {
    return `${location.origin}${location.pathname}${encodeHash(linkPayload(serialize(this.d.store.getState().committed)))}`;
  }

  async shareLink(id: string): Promise<string | null> {
    const rec = await this.record(id);
    if (!rec) return null;
    return `${location.origin}${location.pathname}${encodeHash(linkPayload(rec.data))}`;
  }
}

/** Remove "#p=…" from the address bar so a reload does not import again. */
export function clearHash(): void {
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
}

export interface Initial {
  id: string; plan: Plan; map: FarmMap;
  /** Not stored yet. */
  fresh: boolean;
  /** Reading storage failed: do not store or remember anything that could replace the user's real plans. */
  storageFailed: boolean;
  notice?: Notice;
}

/**
 * The plan to start with: a "#p=" link (imported as a new plan), else the remembered or newest stored plan,
 * else a new plan for `fallback`. A storage error falls back to a new plan with an error notice.
 */
export async function resolveInitial(opts: {
  catalog: Catalog;
  loadMap(farm: FarmTypeId): Promise<FarmMap>;
  storage: PlanManagerDeps['storage'];
  fallback: { farm: FarmTypeId; season: Plan['season'] };
  hash: string;
}): Promise<Initial> {
  const { catalog, loadMap, storage, fallback, hash } = opts;
  let notice: Notice | undefined;
  let storageFailed = false;
  if (hash.startsWith('#p=')) {
    const data = decodeHash(hash);
    const r = data === null ? null : deserialize(fillUids(data), catalog);
    if (r?.plan) {
      const plan = named(r.plan);
      const map = await loadMap(plan.farm);
      return {
        id: newId(), plan, map, fresh: true, storageFailed,
        notice: { kind: 'info', text: r.dropped.length ? droppedText(r.dropped) : T.imported(plan.name) },
      };
    }
    notice = { kind: 'error', text: data === null ? `${T.importFailed} ${T.linkBroken}` : importErrorText(r?.error ?? '') };
  }
  try {
    const list = await listPlans();
    let remembered: string | null = null;
    try { remembered = storage?.getItem(CURRENT_PLAN_KEY) ?? null; } catch { /* blocked storage */ }
    const ids = [...(remembered ? [remembered] : []), ...list.map((p) => p.id)];
    for (const id of ids) {
      const rec = await getPlan(id);
      const r = rec ? deserialize(rec.data, catalog) : null;
      if (!r?.plan) continue;
      const map = await loadMap(r.plan.farm);
      return { id, plan: r.plan, map, fresh: false, storageFailed, notice: notice ?? (r.dropped.length ? { kind: 'info', text: droppedText(r.dropped) } : undefined) };
    }
  } catch (e) {
    console.warn('Reading stored plans failed', e);
    storageFailed = true;
    notice = { kind: 'error', text: T.storageReadFailed };
  }
  const map = await loadMap(fallback.farm);
  return { id: newId(), plan: freshPlan(fallback.farm, map, catalog, fallback.season), map, fresh: true, storageFailed, notice };
}
