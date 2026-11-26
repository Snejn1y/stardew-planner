/**
 * App state: the plan (through History), the tool mode, the selected item, recents/favourites and the selection.
 * The selected item only changes through selectItem(): placing, erasing, selecting, undo and pan never touch it.
 *
 * A stroke (beginStroke … endStroke) collects its commands on a working copy of the plan and pushes them to History
 * as one group at endStroke; cancelStroke drops them, so a cancelled stroke leaves neither the plan nor the redo
 * stack changed. Calls outside a stroke form their own group.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { History, type Command } from '../core/history';
import type { ToolMode } from '../core/input/controller';
import type { TilePos } from '../core/input/stroke';
import type { Catalog, CatalogItem, FarmMap, FarmTypeId, Season } from '../stardew/data/types';
import { addCmd, indexPlan, moveCmd, newPlan, removeCmd, type Placement, type Plan } from '../stardew/plan/model';
import { canPlace, type PlacementCheck, type RuleContext } from '../stardew/rules/place';
import { replacedBy } from '../stardew/rules/replace';
import { planWarnings, type Warning } from '../stardew/rules/warnings';

/** First-launch recents: Iridium Sprinkler, Quality Sprinkler, Scarecrow, Hoe Dirt (game: Tilled Soil), Wood Path, Wood Fence, Bee House, Keg. */
export const DEFAULT_RECENTS: readonly string[] = ['(O)645', '(O)621', '(BC)8', 'hoedirt', '(FL)6', 'fence:322', '(BC)10', '(BC)12'];
export const MAX_RECENTS = 8;
export const RECENTS_KEY = 'sfp.recents';
export const FAVOURITES_KEY = 'sfp.favourites';

export interface KeyValueStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** RFC 4122 v4 uid from crypto.getRandomValues (crypto.randomUUID needs a secure context; LAN http dev has none). */
export function randomUid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface AppState {
  map: FarmMap;
  catalog: Catalog;
  plan: Plan;
  warnings: Warning[];
  mode: ToolMode;
  selectedItem: string | null;
  recents: string[];
  favourites: string[];
  /** uid of the selected placement. */
  selection: string | null;
  canUndo: boolean;
  canRedo: boolean;
  showAllAoe: boolean;
  /** True while a stroke is collecting commands. */
  stroking: boolean;
}

export interface StoreDeps {
  map: FarmMap;
  catalog: Catalog;
  plan?: Plan;
  uid?: () => string;
  storage?: KeyValueStorage | null;
}

interface Stroke { cmds: Command<Plan>[]; plan: Plan; covered: Set<string> }

const tileKey = (x: number, y: number) => `${x},${y}`;

function readList(storage: KeyValueStorage | null, key: string, valid: (id: string) => boolean): string[] | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return null;
    return [...new Set(v.filter((x): x is string => typeof x === 'string' && valid(x)))];
  } catch {
    return null;
  }
}

function writeList(storage: KeyValueStorage | null, key: string, list: string[]): void {
  try { storage?.setItem(key, JSON.stringify(list)); } catch { /* storage full or blocked: keep in memory only */ }
}

export class PlannerStore {
  private readonly catalog: Catalog;
  private readonly items: Map<string, CatalogItem>;
  private readonly uid: () => string;
  private readonly storage: KeyValueStorage | null;
  private map: FarmMap;
  private history: History<Plan>;
  private season: Season;
  private stroke: Stroke | null = null;
  private ctxCache: { plan: Plan; ctx: RuleContext } | null = null;
  private state: AppState;
  private readonly listeners = new Set<() => void>();
  private prevMode: ToolMode = 'paint';

  constructor(deps: StoreDeps) {
    this.catalog = deps.catalog;
    this.items = new Map(deps.catalog.items.map((i) => [i.id, i]));
    this.uid = deps.uid ?? randomUid;
    this.storage = deps.storage ?? null;
    this.map = deps.map;
    const plan = deps.plan ?? newPlan(deps.map.id, deps.map, deps.catalog, this.uid);
    this.season = plan.season;
    this.history = new History(plan);
    const known = (id: string) => this.items.has(id);
    const stored = readList(this.storage, RECENTS_KEY, known);
    const recents = (stored && stored.length ? stored : DEFAULT_RECENTS.filter(known)).slice(0, MAX_RECENTS);
    const favourites = readList(this.storage, FAVOURITES_KEY, known) ?? [];
    this.state = {
      map: this.map, catalog: this.catalog, plan, warnings: [], mode: 'paint',
      selectedItem: recents[0] ?? null, recents, favourites, selection: null,
      canUndo: false, canRedo: false, showAllAoe: false, stroking: false,
    };
    this.state.warnings = planWarnings(this.context());
  }

  // --- subscription ------------------------------------------------------

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getState = (): AppState => this.state;

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** The plan being shown: the stroke's working copy while stroking. */
  private get plan(): Plan {
    const base = this.stroke?.plan ?? this.history.state;
    return base.season === this.season ? base : { ...base, season: this.season };
  }

  /** Re-publish plan-derived state. Warnings are recomputed only outside strokes. */
  private syncPlan(): void {
    const plan = this.plan;
    const exists = this.state.selection !== null && plan.placements.some((p) => p.uid === this.state.selection);
    this.set({
      plan,
      map: this.map,
      warnings: this.stroke ? this.state.warnings : planWarnings(this.context()),
      selection: exists ? this.state.selection : null,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      stroking: this.stroke !== null,
    });
  }

  // --- rules -------------------------------------------------------------

  /** Rule context for the plan currently shown (cached per plan). */
  context(): RuleContext {
    const plan = this.stroke?.plan ?? this.history.state;
    if (this.ctxCache?.plan !== plan) this.ctxCache = { plan, ctx: { map: this.map, catalog: this.catalog, plan, index: indexPlan(plan, this.catalog) } };
    return this.ctxCache.ctx;
  }

  item(id: string | null): CatalogItem | undefined {
    return id === null ? undefined : this.items.get(id);
  }

  /** canPlace on the shown plan; an unknown item is simply not placeable. */
  check(itemId: string, x: number, y: number, ignoreUid?: string): PlacementCheck {
    if (!this.items.has(itemId)) return { ok: false, reason: 'outOfBounds', badTiles: [[x, y]] };
    return canPlace(this.context(), itemId, x, y, ignoreUid ? { ignoreUid } : undefined);
  }

  /** Topmost placement on a tile: 'main' first, then 'ground'. */
  topmostAt(x: number, y: number): Placement | undefined {
    const index = this.context().index;
    return index.at('main', x, y) ?? index.at('ground', x, y);
  }

  // --- tools -------------------------------------------------------------

  selectItem = (id: string): void => {
    const recents = [id, ...this.state.recents.filter((r) => r !== id)].slice(0, MAX_RECENTS);
    writeList(this.storage, RECENTS_KEY, recents);
    const mode = this.state.mode === 'paint' || this.state.mode === 'rect' ? this.state.mode : 'paint';
    this.set({ selectedItem: id, recents, mode, selection: mode === 'paint' || mode === 'rect' ? null : this.state.selection });
  };

  setMode = (mode: ToolMode): void => {
    if (mode === 'pan' && this.state.mode !== 'pan') this.prevMode = this.state.mode;
    this.set({ mode, selection: mode === 'select' ? this.state.selection : null });
  };

  /** Pan on; again restores the mode that was active before. */
  togglePan = (): void => {
    if (this.state.mode === 'pan') this.set({ mode: this.prevMode });
    else this.setMode('pan');
  };

  /** Rectangle on/off for placing. */
  toggleRect = (): void => {
    this.setMode(this.state.mode === 'rect' ? 'paint' : 'rect');
  };

  toggleFavourite = (id: string): void => {
    const has = this.state.favourites.includes(id);
    const favourites = has ? this.state.favourites.filter((f) => f !== id) : [...this.state.favourites, id];
    writeList(this.storage, FAVOURITES_KEY, favourites);
    this.set({ favourites });
  };

  setShowAllAoe = (on: boolean): void => { this.set({ showAllAoe: on }); };

  /** Season is a view setting of the plan: it keeps every placement and is not an undo step. */
  setSeason = (season: Season): void => {
    this.season = season;
    this.syncPlan();
  };

  /** Replace the plan with a fresh one for `farm` (new history). Tool, item, recents and season stay. */
  newPlan = (farm: FarmTypeId, map: FarmMap): void => {
    this.stroke = null;
    this.map = map;
    this.history = new History({ ...newPlan(farm, map, this.catalog, this.uid), season: this.season });
    this.ctxCache = null;
    this.set({ selection: null });
    this.syncPlan();
  };

  undo = (): void => {
    this.endStroke();
    if (this.history.undo()) this.syncPlan();
  };

  redo = (): void => {
    this.endStroke();
    if (this.history.redo()) this.syncPlan();
  };

  // --- strokes -----------------------------------------------------------

  beginStroke = (): void => {
    this.endStroke();
    this.stroke = { cmds: [], plan: this.history.state, covered: new Set() };
    this.syncPlan();
  };

  endStroke = (): void => {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    if (s.cmds.length) {
      this.history.begin();
      for (const c of s.cmds) this.history.push(c);
      this.history.end();
    }
    this.syncPlan();
  };

  cancelStroke = (): void => {
    if (!this.stroke) return;
    this.stroke = null;
    this.syncPlan();
  };

  /** Runs fn inside the open stroke, or inside a stroke of its own. */
  private inStroke(fn: (s: Stroke) => void): void {
    const own = this.stroke === null;
    if (own) this.stroke = { cmds: [], plan: this.history.state, covered: new Set() };
    fn(this.stroke!);
    if (own) this.endStroke();
    else this.syncPlan();
  }

  private run(s: Stroke, cmd: Command<Plan>): void {
    s.plan = cmd.apply(s.plan);
    s.cmds.push(cmd);
  }

  /** Place the selected item at each tile where canPlace is ok, applying what the game replaces. */
  applyStroke = (tiles: TilePos[]): void => {
    const itemId = this.state.selectedItem;
    const item = this.item(itemId);
    if (!item || !itemId) return;
    this.inStroke((s) => {
      for (const { tx, ty } of tiles) {
        if (s.covered.has(tileKey(tx, ty))) continue;
        if (!canPlace(this.context(), itemId, tx, ty).ok) continue;
        for (const uid of replacedBy(this.context(), itemId, tx, ty)) this.run(s, removeCmd(uid));
        this.run(s, addCmd({ uid: this.uid(), itemId, x: tx, y: ty }));
        for (let dy = 0; dy < item.footprint.h; dy++) for (let dx = 0; dx < item.footprint.w; dx++) s.covered.add(tileKey(tx + dx, ty + dy));
      }
    });
  };

  /** Remove the topmost placement on each tile; tiles under something already erased in this stroke are skipped. */
  erase = (tiles: TilePos[]): void => {
    this.inStroke((s) => {
      for (const { tx, ty } of tiles) {
        if (s.covered.has(tileKey(tx, ty))) continue;
        const p = this.topmostAt(tx, ty);
        if (!p) continue;
        const item = this.item(p.itemId);
        this.run(s, removeCmd(p.uid));
        const w = item?.footprint.w ?? 1, h = item?.footprint.h ?? 1;
        for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) s.covered.add(tileKey(p.x + dx, p.y + dy));
      }
    });
  };

  // --- selection ---------------------------------------------------------

  /** Select the topmost placement on the tile, or clear the selection. */
  select = (tx: number, ty: number): void => {
    this.set({ selection: this.topmostAt(tx, ty)?.uid ?? null });
  };

  setSelection = (uid: string | null): void => { this.set({ selection: uid }); };

  selectedPlacement(): Placement | undefined {
    const uid = this.state.selection;
    return uid === null ? undefined : this.plan.placements.find((p) => p.uid === uid);
  }

  /** Move the selection's top-left to (tx, ty). Returns false (and changes nothing) when canPlace refuses. */
  moveSelected = (tx: number, ty: number): boolean => {
    const p = this.selectedPlacement();
    if (!p || !this.items.has(p.itemId)) return false;
    if (p.x === tx && p.y === ty) return true;
    if (!this.check(p.itemId, tx, ty, p.uid).ok) return false;
    this.inStroke((s) => {
      for (const uid of replacedBy(this.context(), p.itemId, tx, ty, { ignoreUid: p.uid })) this.run(s, removeCmd(uid));
      this.run(s, moveCmd(p.uid, tx, ty));
    });
    return true;
  };

  deleteSelected = (): void => {
    const p = this.selectedPlacement();
    if (!p) return;
    this.inStroke((s) => this.run(s, removeCmd(p.uid)));
  };
}

export function createStore(deps: StoreDeps): PlannerStore {
  return new PlannerStore(deps);
}

/** localStorage when it is usable (private mode / blocked storage → null). */
export function browserStorage(): KeyValueStorage | null {
  try {
    const s = window.localStorage;
    s.getItem(RECENTS_KEY);
    return s;
  } catch {
    return null;
  }
}

export const StoreContext = createContext<PlannerStore | null>(null);

export type StoreView = AppState & { store: PlannerStore } & Pick<PlannerStore,
  'selectItem' | 'setMode' | 'togglePan' | 'toggleRect' | 'toggleFavourite' | 'setShowAllAoe' | 'setSeason' | 'undo' | 'redo'
  | 'applyStroke' | 'erase' | 'select' | 'moveSelected' | 'deleteSelected' | 'setSelection'>;

/** Current app state plus the store's actions; re-renders on every state change. */
export function useStore(): StoreView {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside StoreContext');
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return useMemo(() => ({
    ...state, store,
    selectItem: store.selectItem, setMode: store.setMode, togglePan: store.togglePan, toggleRect: store.toggleRect,
    toggleFavourite: store.toggleFavourite, setShowAllAoe: store.setShowAllAoe, setSeason: store.setSeason,
    undo: store.undo, redo: store.redo, applyStroke: store.applyStroke, erase: store.erase, select: store.select,
    moveSelected: store.moveSelected, deleteSelected: store.deleteSelected, setSelection: store.setSelection,
  }), [state, store]);
}
