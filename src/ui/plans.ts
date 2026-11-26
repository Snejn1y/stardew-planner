/**
 * Stored plans: autosave of the current plan, and open / create / import / duplicate / rename / delete / export / share.
 * Storage failures (private mode, quota) never break editing; they are logged and the plan stays in memory.
 */
import { deletePlan, getPlan, listPlans, putPlan, type StoredPlan } from '../core/storage/db';
import { decodeHash, encodeHash, toFile } from '../core/storage/share';
import type { Catalog, FarmMap, FarmTypeId } from '../stardew/data/types';
import { deserialize, newPlan, serialize, type Plan } from '../stardew/plan/model';
import type { PlannerStore } from './store';
import { T } from './text';

export const CURRENT_PLAN_KEY = 'sfp.currentPlan';
export const SAVE_DELAY_MS = 1000;
export const THUMB_EVERY_MS = 10_000;
export const THUMB_WIDTH = 256;

export interface Notice { kind: 'info' | 'error'; text: string }
export type PlanSummary = Omit<StoredPlan, 'data'> & { farm?: string };

export interface PlanManagerDeps {
  store: PlannerStore;
  catalog: Catalog;
  loadMap(farm: FarmTypeId): Promise<FarmMap>;
  /** PNG of the current farm, or undefined when the scene is not available. */
  thumbnail(maxW: number): Promise<Blob | undefined>;
  notify(n: Notice): void;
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

const newId = (): string => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('');

export class PlanManager {
  private readonly d: PlanManagerDeps;
  private readonly now: () => number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The committed plan that is already stored (no save needed while it is the current one). */
  private saved: Plan;
  private thumb: { id: string; blob: Blob | undefined; at: number } = { id: '', blob: undefined, at: -Infinity };
  private switching: Promise<unknown> = Promise.resolve();
  private unsubscribe: (() => void) | undefined;
  private readonly onHidden = () => { if (document.visibilityState === 'hidden') void this.flush(false); };

  constructor(deps: PlanManagerDeps) {
    this.d = deps;
    this.now = deps.now ?? Date.now;
    this.saved = deps.store.getState().committed;
  }

  /** Start autosaving (committed changes after 1 s, and when the page is hidden). */
  start(): void {
    this.dispose();
    this.unsubscribe = this.d.store.subscribe(() => {
      if (this.d.store.getState().committed !== this.saved) this.schedule();
    });
    document.addEventListener('visibilitychange', this.onHidden);
    this.remember(this.d.store.getState().planId);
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

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(true); }, SAVE_DELAY_MS);
  }

  /** Save the current plan now if it changed. `withThumb`: refresh the thumbnail (at most every 10 s). */
  async flush(withThumb = true): Promise<void> {
    clearTimeout(this.timer);
    const st = this.d.store.getState();
    const plan = st.committed;
    if (plan === this.saved) return;
    this.saved = plan;
    await this.save(st.planId, plan, withThumb);
  }

  /** Make sure the current plan exists in storage (first launch, a new or imported plan). */
  async saveCurrent(): Promise<void> {
    const st = this.d.store.getState();
    this.saved = st.committed;
    await this.save(st.planId, st.committed, true);
  }

  private async save(id: string, plan: Plan, withThumb: boolean): Promise<void> {
    if (this.thumb.id !== id) this.thumb = { id, blob: undefined, at: -Infinity };
    const t = this.thumb;
    if (withThumb && this.now() - t.at >= THUMB_EVERY_MS) {
      t.at = this.now();
      try { t.blob = (await this.d.thumbnail(THUMB_WIDTH)) ?? t.blob; } catch { /* keep the old thumbnail */ }
    }
    const rec: StoredPlan = { id, name: plan.name, updatedAt: this.now(), data: serialize(plan), ...(t.blob ? { thumbnail: t.blob } : {}) };
    try {
      await putPlan(rec);
    } catch (e) {
      try { await putPlan({ id, name: rec.name, updatedAt: rec.updatedAt, data: rec.data }); } catch { console.warn('Autosave failed', e); }
    }
  }

  // --- opening and creating ------------------------------------------------

  /** Show a plan under `id`: the previous plan is saved first; the undo history starts over. */
  private async show(id: string, plan: Plan): Promise<void> {
    const map = await this.d.loadMap(plan.farm);
    await this.flush();
    this.d.store.openPlan(id, plan, map);
    this.saved = this.d.store.getState().committed;
    this.thumb = { id, blob: undefined, at: -Infinity };
    this.remember(id);
  }

  /** Run plan-switching operations one after another. */
  private serial<R>(fn: () => Promise<R>): Promise<R> {
    const next = this.switching.then(fn, fn);
    this.switching = next.catch(() => undefined);
    return next;
  }

  /** Stored plans, newest first, with the farm read from each plan's data. */
  async list(): Promise<PlanSummary[]> {
    try {
      const all = await listPlans();
      return await Promise.all(all.map(async (p) => {
        const rec = await getPlan(p.id).catch(() => undefined);
        let farm: string | undefined;
        try { farm = (JSON.parse(rec?.data ?? '') as { farm?: string }).farm; } catch { /* unreadable plan: no farm label */ }
        return farm ? { ...p, farm } : p;
      }));
    } catch (e) {
      console.warn('Listing plans failed', e);
      return [];
    }
  }

  /** Open a stored plan. False when it is missing or unreadable (a notice says why). */
  open(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (id === this.d.store.getState().planId) return true;
      const rec = await getPlan(id).catch(() => undefined);
      const r = rec ? deserialize(rec.data, this.d.catalog) : null;
      if (!r?.plan) { this.d.notify({ kind: 'error', text: T.openFailed }); return false; }
      await this.show(id, r.plan);
      if (r.dropped.length) this.d.notify({ kind: 'info', text: droppedText(r.dropped) });
      return true;
    });
  }

  /** A new stored plan for `farm`; it is saved at once, the previous plan stays in the list. */
  create(farm: FarmTypeId): Promise<void> {
    return this.serial(async () => {
      const map = await this.d.loadMap(farm);
      const plan = { ...newPlan(farm, map, this.d.catalog), season: this.d.store.getState().committed.season };
      await this.add(plan);
    });
  }

  private async add(plan: Plan): Promise<void> {
    await this.show(newId(), plan);
    await this.saveCurrent();
  }

  /** Import a plan file or link payload as a new plan. Never throws; true when a plan was opened. */
  importText(text: string): Promise<boolean> {
    return this.serial(async () => {
      const r = deserialize(text, this.d.catalog);
      if (!r.plan) { this.d.notify({ kind: 'error', text: importErrorText(r.error ?? '') }); return false; }
      try {
        await this.add(r.plan);
      } catch (e) {
        console.error(e);
        this.d.notify({ kind: 'error', text: `${T.importFailed} ${T.importBroken}` });
        return false;
      }
      this.d.notify(r.dropped.length ? { kind: 'info', text: droppedText(r.dropped) } : { kind: 'info', text: T.imported(r.plan.name) });
      return true;
    });
  }

  importHash(hash: string): Promise<boolean> {
    const data = decodeHash(hash);
    if (data === null) {
      this.d.notify({ kind: 'error', text: `${T.importFailed} ${T.linkBroken}` });
      return Promise.resolve(false);
    }
    return this.importText(data);
  }

  // --- per-plan actions ----------------------------------------------------

  /** Stored record of a plan (the current one is flushed first). */
  private async record(id: string): Promise<StoredPlan | undefined> {
    if (id === this.d.store.getState().planId) await this.flush();
    return getPlan(id);
  }

  async duplicate(id: string): Promise<void> {
    const rec = await this.record(id);
    if (!rec) return;
    const name = T.copyName(rec.name);
    const data = JSON.stringify({ ...(JSON.parse(rec.data) as object), name });
    await putPlan({ ...rec, id: newId(), name, data, updatedAt: this.now() });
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
    await putPlan({ ...rec, name: clean, data: JSON.stringify({ ...(JSON.parse(rec.data) as object), name: clean }) });
  }

  /** Delete a plan. Deleting the open one switches to the newest other plan, or a new Standard plan. */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const wasCurrent = id === this.d.store.getState().planId;
      if (wasCurrent) { clearTimeout(this.timer); this.saved = this.d.store.getState().committed; }
      await deletePlan(id);
      if (!wasCurrent) return;
      for (const p of await this.list()) {
        const rec = await getPlan(p.id).catch(() => undefined);
        const r = rec ? deserialize(rec.data, this.d.catalog) : null;
        if (r?.plan) { await this.show(p.id, r.plan); return; }
      }
      const map = await this.d.loadMap('standard');
      await this.add(newPlan('standard', map, this.d.catalog));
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

  async shareLink(id: string): Promise<string | null> {
    const rec = await this.record(id);
    if (!rec) return null;
    return `${location.origin}${location.pathname}${encodeHash(rec.data)}`;
  }
}

/** Remove "#p=…" from the address bar so a reload does not import again. */
export function clearHash(): void {
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
}

export interface Initial { id: string; plan: Plan; map: FarmMap; /** Not stored yet. */ fresh: boolean; notice?: Notice }

/**
 * The plan to start with: a "#p=" link (imported as a new plan), else the remembered or newest stored plan,
 * else a new plan for `fallback`. Storage problems fall through to the next option.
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
  if (hash.startsWith('#p=')) {
    const data = decodeHash(hash);
    const r = data === null ? null : deserialize(data, catalog);
    if (r?.plan) {
      const map = await loadMap(r.plan.farm);
      return {
        id: newId(), plan: r.plan, map, fresh: true,
        notice: { kind: 'info', text: r.dropped.length ? droppedText(r.dropped) : T.imported(r.plan.name) },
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
      const rec = await getPlan(id).catch(() => undefined);
      const r = rec ? deserialize(rec.data, catalog) : null;
      if (!r?.plan) continue;
      const map = await loadMap(r.plan.farm);
      return { id, plan: r.plan, map, fresh: false, notice: notice ?? (r.dropped.length ? { kind: 'info', text: droppedText(r.dropped) } : undefined) };
    }
  } catch (e) {
    console.warn('Reading stored plans failed', e);
  }
  const map = await loadMap(fallback.farm);
  return { id: newId(), plan: { ...newPlan(fallback.farm, map, catalog), season: fallback.season }, map, fresh: true, notice };
}
