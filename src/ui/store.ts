/**
 * App state: the plan (through History), the tool mode, the selected item, the pinned items (favourites) and the selection.
 * The selected item only changes through selectItem(): placing, erasing, selecting, undo and pan never touch it.
 *
 * A stroke (beginStroke … endStroke) collects its commands on a working copy of the plan and pushes them to History
 * as one group at endStroke; cancelStroke drops them, so a cancelled stroke leaves neither the plan nor the redo
 * stack changed. Calls outside a stroke form their own group. Undo/redo during a stroke drops the stroke's work and
 * leaves it dead: its later tiles are ignored until it ends.
 * During a stroke the rule context is updated in place (live index), so a big rectangle stays linear in its size.
 */
import { createContext, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import { History, type Command } from '../core/history';
import { randomUid } from '../core/uid';
import type { ToolMode } from '../core/input/controller';
import { placeGreedy, rectOutline, type TilePos } from '../core/input/stroke';
import type { Catalog, CatalogItem, FarmMap, Season } from '../stardew/data/types';
import { AOE_KINDS, type AoeKind } from '../stardew/render/aoeStyle';
import {
  addCmd, indexPlan, liveIndex, moveCmd, newPlan, removeCmd, replaceItemCmd, type LiveIndex, type Placement, type Plan,
} from '../stardew/plan/model';
import { Failures, PRIORITY } from '../stardew/rules/check';
import { canPlace, type PlacementCheck, type RejectReason, type RuleContext } from '../stardew/rules/place';
import { replacedBy } from '../stardew/rules/replace';
import { planWarnings, type Warning } from '../stardew/rules/warnings';
import { isMovableOnly, stacksAdded, stacksRemoved } from '../stardew/rules/world';

/** Pinned items (the toolbar strip), in pin order. The old `sfp.recents` key is no longer read. */
export const FAVOURITES_KEY = 'sfp.favourites';
/** The tool item, so it survives a reload. */
export const SELECTED_KEY = 'sfp.selected';
/** Rectangle variant chosen per item id (only items whose variant the user changed). */
export const RECT_VARIANT_KEY = 'sfp.rectVariant';
/** Grid on/off ('0' = off). */
export const GRID_KEY = 'sfp.grid';

/** Rectangle tool: `outline` places only the frame (Рамка), `fill` every tile (Заливка). */
export type RectVariant = 'outline' | 'fill';
const isVariant = (v: unknown): v is RectVariant => v === 'outline' || v === 'fill';

export interface KeyValueStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export { randomUid };

/** What one applyStroke call did: placements added, tiles refused (each once) and the reason to show for them. */
export interface StrokeResult { placed: number; refused: [number, number][]; reason: RejectReason | undefined }

type PlaceMode = 'paint' | 'rect';
const isPlacing = (m: ToolMode): m is PlaceMode => m === 'paint' || m === 'rect';

export interface AppState {
  map: FarmMap;
  catalog: Catalog;
  /** The plan being shown (the stroke's working copy while stroking). */
  plan: Plan;
  /** The committed plan (History); changes only on commit, undo/redo, season or a new plan. */
  committed: Plan;
  warnings: Warning[];
  mode: ToolMode;
  selectedItem: string | null;
  /** Pinned items, in the order they were pinned (or moved). */
  favourites: string[];
  /** The rectangle variant for the selected item. */
  rectVariant: RectVariant;
  /**
   * What placing puts down: the selected item turned to `rotation` (rotatable furniture: one of item.rotations),
   * else the selected item itself.
   */
  placeItem: string | null;
  /** Index into the selected item's rotations (0 = default; reset when another item is selected). */
  rotation: number;
  /** uids of the selected (outlined) placements, in selection order; empty = nothing selected. */
  selection: string[];
  /** Tile grid shown at every zoom level. */
  showGrid: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Zone kinds shown for every placement (empty: only the selection's zones). */
  aoeKinds: AoeKind[];
  /** Any zone kind is shown for every placement. */
  showAllAoe: boolean;
  /** True while a stroke is collecting commands. */
  stroking: boolean;
  /** Id of the stored plan being edited. */
  planId: string;
}

export interface StoreDeps {
  map: FarmMap;
  catalog: Catalog;
  plan?: Plan;
  uid?: () => string;
  planId?: string;
  storage?: KeyValueStorage | null;
}

type LiveCtx = RuleContext & { index: LiveIndex };
/**
 * `covered`: tiles under something placed in this stroke (placing skips them).
 * `erased`: tiles the eraser visited in this stroke, in order; `dragging` once the stroke counts as a drag.
 */
interface Stroke {
  dead: boolean; cmds: Command<Plan>[]; plan: Plan; ctx: LiveCtx; covered: Set<string>;
  erased: Map<string, TilePos>; dragging: boolean;
}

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

function readValue(storage: KeyValueStorage | null, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

function writeValue(storage: KeyValueStorage | null, key: string, value: string): void {
  try { storage?.setItem(key, value); } catch { /* storage full or blocked: keep in memory only */ }
}

function readVariants(storage: KeyValueStorage | null): Map<string, RectVariant> {
  const out = new Map<string, RectVariant>();
  try {
    const v: unknown = JSON.parse(readValue(storage, RECT_VARIANT_KEY) ?? '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (isVariant(x)) out.set(k, x);
  } catch { /* broken: defaults */ }
  return out;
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
  private name: string;
  private stroke: Stroke | null = null;
  /** After a commit, History holds an equal re-applied copy of the stroke's plan; show the stroke's object instead. */
  private alias: { from: Plan; to: Plan } | null = null;
  private seasoned: { base: Plan; season: Season; name: string; plan: Plan } | null = null;
  private ctxCache: { plan: Plan; ctx: RuleContext } | null = null;
  /** Committed plan the warnings were computed for. */
  private warnedFor: Plan | null = null;
  private state: AppState;
  private readonly listeners = new Set<() => void>();
  private prevMode: ToolMode = 'paint';
  private placeMode: PlaceMode = 'paint';
  private readonly variants: Map<string, RectVariant>;

  constructor(deps: StoreDeps) {
    this.catalog = deps.catalog;
    this.items = new Map(deps.catalog.items.map((i) => [i.id, i]));
    this.uid = deps.uid ?? randomUid;
    this.storage = deps.storage ?? null;
    this.map = deps.map;
    const plan = deps.plan ?? newPlan(deps.map.id, deps.map, deps.catalog, this.uid);
    this.season = plan.season;
    this.name = plan.name;
    this.history = new History(plan);
    const known = (id: string) => this.pickable(id);
    const favourites = readList(this.storage, FAVOURITES_KEY, known) ?? [];
    const stored = readValue(this.storage, SELECTED_KEY);
    const selectedItem = stored !== null && known(stored) ? stored : favourites[0] ?? null;
    this.variants = readVariants(this.storage);
    this.state = {
      map: this.map, catalog: this.catalog, plan, committed: plan, warnings: [], mode: 'paint',
      selectedItem, favourites, rectVariant: this.rectVariantFor(selectedItem), placeItem: selectedItem, rotation: 0, selection: [],
      showGrid: readValue(this.storage, GRID_KEY) !== '0',
      canUndo: false, canRedo: false, aoeKinds: [], showAllAoe: false, stroking: false, planId: deps.planId ?? this.uid(),
    };
    this.state.warnings = planWarnings(this.context());
    this.warnedFor = plan;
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

  private live(): Stroke | null {
    return this.stroke && !this.stroke.dead ? this.stroke : null;
  }

  /** History's plan (aliased to the committed stroke's object when equal). */
  private committedBase(): Plan {
    const h = this.history.state;
    return this.alias?.from === h ? this.alias.to : h;
  }

  /** The base plan with the view settings (season, name) applied; the same object while nothing differs. */
  private withSeason(base: Plan): Plan {
    if (base.season === this.season && base.name === this.name) return base;
    const c = this.seasoned;
    if (c && c.base === base && c.season === this.season && c.name === this.name) return c.plan;
    const plan = { ...base, season: this.season, name: this.name };
    this.seasoned = { base, season: this.season, name: this.name, plan };
    return plan;
  }

  /** Re-publish plan-derived state. Warnings are recomputed only outside strokes. */
  private syncPlan(): void {
    const live = this.live();
    const committed = this.withSeason(this.committedBase());
    const plan = live ? this.withSeason(live.plan) : committed;
    let selection = this.state.selection;
    if (selection.length) {
      const uids = new Set(plan.placements.map((p) => p.uid));
      if (!selection.every((u) => uids.has(u))) selection = selection.filter((u) => uids.has(u));
    }
    let warnings = this.state.warnings;
    if (!live && this.warnedFor !== this.committedBase()) {
      this.warnedFor = this.committedBase();
      warnings = planWarnings(this.context());
    }
    this.set({
      plan,
      committed,
      map: this.map,
      warnings,
      selection,
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      stroking: this.stroke !== null,
    });
  }

  // --- rules -------------------------------------------------------------

  /** Rule context for the plan currently shown (live during a stroke, else cached per plan). */
  context(): RuleContext {
    const live = this.live();
    if (live) return live.ctx;
    const plan = this.committedBase();
    if (this.ctxCache?.plan !== plan) this.ctxCache = { plan, ctx: { map: this.map, catalog: this.catalog, plan, index: indexPlan(plan, this.catalog) } };
    return this.ctxCache.ctx;
  }

  item(id: string | null): CatalogItem | undefined {
    return id === null ? undefined : this.items.get(id);
  }

  /**
   * Whether the item can be the tool item: known, not movableOnly (Farmhouse, Greenhouse are only moved) and not a
   * rotation of another item (the default rotation is picked; rotateTool turns it).
   */
  pickable(id: string): boolean {
    const item = this.items.get(id);
    return !!item && !isMovableOnly(item) && !item.rotationOf;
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

  /** What the eraser removes on a tile: the topmost placement, skipping movableOnly ones (the ground under them stays erasable). */
  erasableAt(x: number, y: number): Placement | undefined {
    const index = this.context().index;
    const main = index.at('main', x, y);
    if (main && !isMovableOnly(this.items.get(main.itemId))) return main;
    const ground = index.at('ground', x, y);
    return ground && !isMovableOnly(this.items.get(ground.itemId)) ? ground : undefined;
  }

  // --- tools -------------------------------------------------------------

  selectItem = (id: string): void => {
    if (!this.pickable(id)) return;
    writeValue(this.storage, SELECTED_KEY, id);
    const mode = isPlacing(this.state.mode) ? this.state.mode : this.placeMode;
    this.set({ selectedItem: id, mode, rectVariant: this.rectVariantFor(id), placeItem: id, rotation: 0, selection: [] });
  };

  /**
   * Eyedropper: take the topmost placement's item on the tile (turned as it stands) as the item to place and go back
   * to placing. False when there is nothing there or the item cannot be placed by hand (e.g. the farmhouse).
   */
  pickAt = (tx: number, ty: number): boolean => {
    const p = this.topmostAt(tx, ty);
    const item = p && this.items.get(p.itemId);
    if (!p || !item) return false;
    const base = item.rotationOf ?? item.id;
    if (!this.pickable(base)) return false;
    this.selectItem(base);
    const rotation = this.items.get(base)?.rotations?.indexOf(p.itemId) ?? -1;
    if (rotation > 0) this.set({ rotation, placeItem: p.itemId });
    return true;
  };

  /** Turn the tool item to its next rotation (rotatable furniture only). */
  rotateTool = (): void => {
    const rots = this.item(this.state.selectedItem)?.rotations;
    if (!rots || rots.length < 2) return;
    const rotation = (this.state.rotation + 1) % rots.length;
    this.set({ rotation, placeItem: rots[rotation] });
  };

  /** The user's choice for the item, else outline for fences and gates (frames), fill for everything else. */
  rectVariantFor(id: string | null): RectVariant {
    if (id === null) return 'fill';
    return this.variants.get(id) ?? (this.items.get(id)?.kind === 'fence' ? 'outline' : 'fill');
  }

  /** Set the rectangle variant for the selected item and remember it for that item. */
  setRectVariant = (v: RectVariant): void => {
    const id = this.state.selectedItem;
    if (id === null) return;
    this.variants.set(id, v);
    writeValue(this.storage, RECT_VARIANT_KEY, JSON.stringify(Object.fromEntries(this.variants)));
    this.set({ rectVariant: v });
  };

  /**
   * Preview of a rectangle over `tiles`, computed like the commit (rectTargets + placeGreedy, checked on the shown
   * plan): the anchors that will be placed, and the tiles to draw: their whole footprints ok, refused tiles not ok.
   */
  rectPreview(tiles: TilePos[]): { anchors: TilePos[]; tiles: TilePos[]; ok: boolean[] } {
    const id = this.state.placeItem;
    const item = this.item(id);
    if (!id || !item) return { anchors: [], tiles: [], ok: [] };
    const { w, h } = item.footprint;
    const bad = new Map<string, TilePos>();
    const covered = new Set<string>();
    const anchors = placeGreedy(this.rectTargets(tiles), w, h, covered, (t) => {
      const c = this.check(id, t.tx, t.ty);
      if (!c.ok) for (const [tx, ty] of c.badTiles) bad.set(tileKey(tx, ty), { tx, ty });
      return c.ok;
    });
    const out: TilePos[] = [], ok: boolean[] = [];
    for (const a of anchors) for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) { out.push({ tx: a.tx + dx, ty: a.ty + dy }); ok.push(true); }
    for (const t of bad.values()) { out.push(t); ok.push(false); }
    return { anchors, tiles: out, ok };
  }

  /**
   * What a rectangle over `tiles` (a full tileRect) places for the selected item: fill → the tiles themselves
   * (applyStroke skips tiles a multi-tile item already covers); outline → the frame anchors (rectOutline).
   */
  rectTargets(tiles: TilePos[]): TilePos[] {
    const item = this.item(this.state.placeItem);
    if (!item || !tiles.length || this.state.rectVariant === 'fill') return tiles;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of tiles) { x0 = Math.min(x0, t.tx); y0 = Math.min(y0, t.ty); x1 = Math.max(x1, t.tx); y1 = Math.max(y1, t.ty); }
    return rectOutline({ tx: x0, ty: y0 }, { tx: x1, ty: y1 }, item.footprint.w, item.footprint.h);
  }

  /** Pan and select keep the selection; placing and erasing clear it. */
  setMode = (mode: ToolMode): void => {
    if (mode === 'pan' && this.state.mode !== 'pan') this.prevMode = this.state.mode;
    if (isPlacing(mode)) this.placeMode = mode;
    this.set({ mode, selection: mode === 'select' || mode === 'pan' ? this.state.selection : [] });
  };

  /** Pan on; again restores the mode that was active before. */
  togglePan = (): void => {
    if (this.state.mode === 'pan') this.setMode(this.prevMode);
    else this.setMode('pan');
  };

  /** Rectangle on/off for placing. */
  toggleRect = (): void => {
    this.setMode(this.state.mode === 'rect' ? 'paint' : 'rect');
  };

  /** Select, eraser or eyedropper on; again returns to the last placing mode (paint or rect). */
  toggleTool = (tool: 'select' | 'erase' | 'pick'): void => {
    this.setMode(this.state.mode === tool ? this.placeMode : tool);
  };

  /** Pin (append to the strip) or unpin an item. Never changes the selected item. */
  toggleFavourite = (id: string): void => {
    const has = this.state.favourites.includes(id);
    if (!has && !this.pickable(id)) return;
    this.setFavourites(has ? this.state.favourites.filter((f) => f !== id) : [...this.state.favourites, id]);
  };

  /** Move a pinned item one place left (-1) or right (+1) in the strip; no-op at the ends. */
  moveFavourite = (id: string, dir: -1 | 1): void => {
    const list = [...this.state.favourites];
    const i = list.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.setFavourites(list);
  };

  private setFavourites(favourites: string[]): void {
    writeList(this.storage, FAVOURITES_KEY, favourites);
    this.set({ favourites });
  }

  /** Every zone kind on, or all off. */
  setShowAllAoe = (on: boolean): void => { this.setAoeKinds(on ? [...AOE_KINDS] : []); };

  /** Show these zone kinds for every placement (kept in AOE_KINDS order). */
  setAoeKinds = (kinds: AoeKind[]): void => {
    const aoeKinds = AOE_KINDS.filter((k) => kinds.includes(k));
    this.set({ aoeKinds, showAllAoe: aoeKinds.length > 0 });
  };

  /** Turn one zone kind on or off. */
  toggleAoeKind = (kind: AoeKind): void => {
    const cur = this.state.aoeKinds;
    this.setAoeKinds(cur.includes(kind) ? cur.filter((k) => k !== kind) : [...cur, kind]);
  };

  /** Show or hide the tile grid (remembered). */
  setShowGrid = (on: boolean): void => {
    writeValue(this.storage, GRID_KEY, on ? '1' : '0');
    this.set({ showGrid: on });
  };

  /** Season is a view setting of the plan: it keeps every placement and is not an undo step. */
  setSeason = (season: Season): void => {
    this.season = season;
    this.syncPlan();
  };

  /** The name is a plan setting like the season: not an undo step. */
  setName = (name: string): void => {
    this.name = name;
    this.syncPlan();
  };

  /** Show another stored plan: new history, the plan's own season and name. Tool, item and pins stay. */
  openPlan = (planId: string, plan: Plan, map: FarmMap): void => {
    this.stroke = null;
    this.alias = null;
    this.map = map;
    this.season = plan.season;
    this.name = plan.name;
    this.history = new History(plan);
    this.ctxCache = null;
    this.warnedFor = null;
    this.set({ selection: [], planId });
    this.syncPlan();
  };

  undo = (): void => {
    this.killStroke();
    if (this.history.undo()) this.syncPlan();
  };

  redo = (): void => {
    this.killStroke();
    if (this.history.redo()) this.syncPlan();
  };

  /** Undo/redo mid-stroke: drop the stroke's work and ignore the rest of it. */
  private killStroke(): void {
    const s = this.stroke;
    if (!s || s.dead) return;
    s.dead = true;
    s.cmds = [];
    this.syncPlan();
  }

  // --- strokes -----------------------------------------------------------

  private openStroke(): Stroke {
    const plan = this.committedBase();
    return { dead: false, cmds: [], plan, ctx: { map: this.map, catalog: this.catalog, plan, index: liveIndex(plan, this.catalog) }, covered: new Set(), erased: new Map(), dragging: false };
  }

  /** Starts a stroke. Placing or erasing clears the selection. */
  beginStroke = (): void => {
    this.endStroke();
    this.stroke = this.openStroke();
    if (this.state.mode !== 'select' && this.state.selection.length) this.set({ selection: [] });
    this.syncPlan();
  };

  endStroke = (): void => {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    if (!s.dead && s.cmds.length) {
      this.history.begin();
      for (const c of s.cmds) this.history.push(c);
      this.history.end();
      this.alias = { from: this.history.state, to: s.plan };
      this.ctxCache = { plan: s.plan, ctx: s.ctx };
    }
    this.syncPlan();
  };

  cancelStroke = (): void => {
    if (!this.stroke) return;
    this.stroke = null;
    this.syncPlan();
  };

  /** Runs fn inside the open stroke, or inside a stroke of its own. A dead stroke ignores it. */
  private inStroke(fn: (s: Stroke) => void): void {
    if (this.stroke?.dead) return;
    const own = this.stroke === null;
    if (own) this.stroke = this.openStroke();
    fn(this.stroke!);
    if (own) this.endStroke();
    else this.syncPlan();
  }

  private run(s: Stroke, cmd: Command<Plan>): void {
    s.plan = cmd.apply(s.plan);
    s.ctx.plan = s.plan;
    s.cmds.push(cmd);
  }

  private addP(s: Stroke, p: Placement): void {
    this.run(s, addCmd(p));
    s.ctx.index.add(p);
    stacksAdded(s.ctx, p);
  }

  private removeP(s: Stroke, uid: string): boolean {
    const p = s.plan.placements.find((q) => q.uid === uid);
    if (!p) return false;
    this.run(s, removeCmd(uid));
    s.ctx.index.remove(p);
    stacksRemoved(s.ctx, p);
    return true;
  }

  /**
   * Place the selected item at each tile where canPlace is ok (placeGreedy: anchors overlapping this stroke's own
   * placements are skipped), applying what the game replaces.
   * Reports how many were placed, the failing tiles of every refused placement (for the red flash) and the
   * highest-priority reason among them.
   */
  applyStroke = (tiles: TilePos[]): StrokeResult => {
    const itemId = this.state.placeItem;
    const item = this.item(itemId);
    const result: StrokeResult = { placed: 0, refused: [], reason: undefined };
    if (!item || !itemId) return result;
    const reasons = new Set<RejectReason>();
    const refused = new Set<string>();
    this.inStroke((s) => {
      result.placed = placeGreedy(tiles, item.footprint.w, item.footprint.h, s.covered, ({ tx, ty }) => {
        const check = canPlace(s.ctx, itemId, tx, ty);
        if (!check.ok) {
          if (check.reason) reasons.add(check.reason);
          for (const t of check.badTiles) {
            const k = tileKey(t[0], t[1]);
            if (!refused.has(k)) { refused.add(k); result.refused.push(t); }
          }
          return false;
        }
        for (const uid of replacedBy(s.ctx, itemId, tx, ty)) this.removeP(s, uid);
        this.addP(s, { uid: this.uid(), itemId, x: tx, y: ty });
        return true;
      }).length;
    });
    result.reason = PRIORITY.find((r) => reasons.has(r));
    return result;
  };

  /**
   * Eraser. Until the stroke is a drag it is a tap: its first tile loses only the topmost erasable placement (see
   * erasableAt) and later tiles (a wobble across a tile edge) are only remembered. Once it is a drag, every tile it
   * visited, the first included, and every later one loses everything erasable on both layers.
   * `drag`: the stroke is a drag from now on (MapView: the controller's strokeDrag). Without it, a stroke is a drag
   * once it has visited two tiles. Farmhouse/Greenhouse are never erased.
   */
  erase = (tiles: TilePos[], drag?: boolean): void => {
    this.inStroke((s) => {
      const tapTile = s.erased.size === 0 ? tiles[0] : undefined;
      for (const t of tiles) s.erased.set(tileKey(t.tx, t.ty), t);
      if (!s.dragging && (drag ?? s.erased.size > 1)) {
        s.dragging = true;
        for (const t of s.erased.values()) this.clearTile(s, t);
        return;
      }
      if (s.dragging) {
        for (const t of tiles) this.clearTile(s, t);
        return;
      }
      if (tapTile) {
        const p = this.erasableAt(tapTile.tx, tapTile.ty);
        if (p) this.removeP(s, p.uid);
      }
    });
  };

  /** Tiles an eraser drag has visited so far (empty while the stroke is still a tap). */
  erasedTiles(): TilePos[] {
    const s = this.live();
    return s?.dragging ? [...s.erased.values()] : [];
  }

  /** Remove every erasable placement covering the tile, on both layers. */
  private clearTile(s: Stroke, { tx, ty }: TilePos): void {
    for (const layer of ['main', 'ground'] as const) {
      for (let p = s.ctx.index.at(layer, tx, ty); p && !isMovableOnly(this.items.get(p.itemId)); p = s.ctx.index.at(layer, tx, ty)) {
        if (!this.removeP(s, p.uid)) break;
      }
    }
  }

  // --- selection ---------------------------------------------------------

  /**
   * Select the topmost placement on the tile (nothing there: clear). `additive` (Shift): add it to the selection, or
   * take it out when it is already selected; an empty tile then keeps the selection.
   */
  select = (tx: number, ty: number, additive = false): void => {
    const uid = this.topmostAt(tx, ty)?.uid;
    if (!additive) { this.set({ selection: uid ? [uid] : [] }); return; }
    if (!uid) return;
    const cur = this.state.selection;
    this.set({ selection: cur.includes(uid) ? cur.filter((u) => u !== uid) : [...cur, uid] });
  };

  /**
   * Select every placement whose footprint touches the rectangle spanned by tiles a and b (both layers, in plan
   * order). `additive` (Shift): add them to the selection.
   */
  selectRect = (a: TilePos, b: TilePos, additive = false): void => {
    const x0 = Math.min(a.tx, b.tx), x1 = Math.max(a.tx, b.tx), y0 = Math.min(a.ty, b.ty), y1 = Math.max(a.ty, b.ty);
    const hit: string[] = [];
    for (const p of this.state.plan.placements) {
      const item = this.items.get(p.itemId);
      if (!item) continue;
      if (p.x <= x1 && p.x + item.footprint.w - 1 >= x0 && p.y <= y1 && p.y + item.footprint.h - 1 >= y0) hit.push(p.uid);
    }
    if (!additive) { this.set({ selection: hit }); return; }
    const cur = new Set(this.state.selection);
    this.set({ selection: [...this.state.selection, ...hit.filter((u) => !cur.has(u))] });
  };

  /** Outline one placement (or none) without changing the mode or the selected item (e.g. from the warnings list). */
  setSelection = (uid: string | null): void => { this.set({ selection: uid === null ? [] : [uid] }); };

  /** The selected placements, in plan order. */
  selectedPlacements(): Placement[] {
    const sel = this.state.selection;
    if (!sel.length) return [];
    const set = new Set(sel);
    return this.state.plan.placements.filter((p) => set.has(p.uid));
  }

  /** The selected placement when exactly one is selected. */
  selectedPlacement(): Placement | undefined {
    const list = this.selectedPlacements();
    return list.length === 1 ? list[0] : undefined;
  }

  /** Move the single selection's top-left to (tx, ty). Returns false (and changes nothing) when canPlace refuses. */
  moveSelected = (tx: number, ty: number): boolean => {
    const p = this.selectedPlacement();
    if (!p || !this.items.has(p.itemId) || this.stroke?.dead) return false;
    if (p.x === tx && p.y === ty) return true;
    if (!this.check(p.itemId, tx, ty, p.uid).ok) return false;
    this.inStroke((s) => {
      for (const uid of replacedBy(s.ctx, p.itemId, tx, ty, { ignoreUid: p.uid })) this.removeP(s, uid);
      this.run(s, moveCmd(p.uid, tx, ty));
      s.ctx = { map: this.map, catalog: this.catalog, plan: s.plan, index: liveIndex(s.plan, this.catalog) };
    });
    return true;
  };

  /**
   * Moving the whole selection by (dx, dy), worked out on a stroke of its own (not yet committed). The group moves
   * rigidly: every member is taken off the plan and put back moved, ground layer first (crops need their soil),
   * each checked with canPlace against the plan as it is by then and applying what the game replaces. Farmhouse
   * and Greenhouse cannot be put back as new: they are moved in place (canPlace with ignoreUid), before the rest.
   */
  private groupMove(dx: number, dy: number): { stroke: Stroke; check: PlacementCheck } {
    const s = this.openStroke();
    const failures = new Failures();
    const group = this.selectedPlacements();
    const fixed = group.filter((p) => isMovableOnly(this.items.get(p.itemId)));
    const rest = group.filter((p) => !isMovableOnly(this.items.get(p.itemId)));
    for (const p of rest) this.removeP(s, p.uid);
    const fail = (c: PlacementCheck) => { for (const [x, y] of c.badTiles) failures.add(x, y, c.reason); };
    for (const p of fixed) {
      const x = p.x + dx, y = p.y + dy;
      const c = canPlace(s.ctx, p.itemId, x, y, { ignoreUid: p.uid });
      if (!c.ok) { fail(c); continue; }
      for (const uid of replacedBy(s.ctx, p.itemId, x, y, { ignoreUid: p.uid })) this.removeP(s, uid);
      this.run(s, moveCmd(p.uid, x, y));
      s.ctx = { map: this.map, catalog: this.catalog, plan: s.plan, index: liveIndex(s.plan, this.catalog) };
    }
    const rank = (p: Placement) => (this.items.get(p.itemId)?.layer === 'ground' ? 0 : 1);
    for (const p of [...rest].sort((a, b) => rank(a) - rank(b))) {
      const x = p.x + dx, y = p.y + dy;
      const c = canPlace(s.ctx, p.itemId, x, y);
      if (!c.ok) { fail(c); continue; }
      for (const uid of replacedBy(s.ctx, p.itemId, x, y)) this.removeP(s, uid);
      this.addP(s, { ...p, x, y });
    }
    return { stroke: s, check: failures.result() };
  }

  /** Whether the selection can move by (dx, dy), and the tiles that refuse it. */
  checkMoveSelection(dx: number, dy: number): PlacementCheck {
    const group = this.selectedPlacements();
    if (!group.length) return { ok: false, badTiles: [] };
    if (group.length === 1) return this.check(group[0].itemId, group[0].x + dx, group[0].y + dy, group[0].uid);
    return this.groupMove(dx, dy).check;
  }

  /** Move the whole selection by (dx, dy) as one undo step. Returns false (and changes nothing) when any member is refused. */
  moveSelection = (dx: number, dy: number): boolean => {
    const group = this.selectedPlacements();
    if (!group.length || this.stroke) return false;
    if (dx === 0 && dy === 0) return true;
    if (group.length === 1) return this.moveSelected(group[0].x + dx, group[0].y + dy);
    const { stroke, check } = this.groupMove(dx, dy);
    if (!check.ok) return false;
    this.stroke = stroke;
    this.endStroke();
    return true;
  };

  /** The next rotation of the placement that fits where it stands, or undefined. */
  private nextRotation(p: Placement): string | undefined {
    const rots = this.items.get(p.itemId)?.rotations;
    if (!rots || rots.length < 2) return undefined;
    const at = rots.indexOf(p.itemId);
    for (let i = 1; i < rots.length; i++) {
      const id = rots[(at + i) % rots.length];
      if (this.check(id, p.x, p.y, p.uid).ok) return id;
    }
    return undefined;
  }

  /** Whether the selection is one rotatable placement. */
  canRotateSelected(): boolean {
    const p = this.selectedPlacement();
    return !!p && (this.items.get(p.itemId)?.rotations?.length ?? 0) > 1;
  }

  /**
   * Turn the single selected placement to its next rotation that fits where it stands (skipping ones that do not).
   * Returns false (and changes nothing) when none fits.
   */
  rotateSelected = (): boolean => {
    const p = this.selectedPlacement();
    if (!p || this.stroke?.dead) return false;
    const id = this.nextRotation(p);
    if (!id) return false;
    this.inStroke((s) => {
      for (const uid of replacedBy(s.ctx, id, p.x, p.y, { ignoreUid: p.uid })) this.removeP(s, uid);
      this.run(s, replaceItemCmd(p.uid, id));
      s.ctx = { map: this.map, catalog: this.catalog, plan: s.plan, index: liveIndex(s.plan, this.catalog) };
    });
    return true;
  };

  /** Rotate the selection (select mode) or the tool item (placing). */
  rotate = (): void => {
    if (this.state.mode === 'select') this.rotateSelected();
    else this.rotateTool();
  };

  /** Delete every selected placement except Farmhouse/Greenhouse, as one undo step. */
  deleteSelected = (): void => {
    const list = this.selectedPlacements().filter((p) => !isMovableOnly(this.items.get(p.itemId)));
    if (!list.length) return;
    this.inStroke((s) => { for (const p of list) this.removeP(s, p.uid); });
  };
}

export function createStore(deps: StoreDeps): PlannerStore {
  return new PlannerStore(deps);
}

/** localStorage when it is usable (private mode / blocked storage → null). */
export function browserStorage(): KeyValueStorage | null {
  try {
    const s = window.localStorage;
    s.getItem(FAVOURITES_KEY);
    return s;
  } catch {
    return null;
  }
}

export const StoreContext = createContext<PlannerStore | null>(null);

/** The store instance (its actions are bound and stable). */
export function usePlanner(): PlannerStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside StoreContext');
  return store;
}

/** Shallow equality of two plain objects (or Object.is for anything else). */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export type StoreView = AppState & { store: PlannerStore } & Pick<PlannerStore,
  'selectItem' | 'setMode' | 'togglePan' | 'toggleRect' | 'toggleTool' | 'toggleFavourite' | 'moveFavourite' | 'setRectVariant' | 'setShowAllAoe' | 'setSeason'
  | 'undo' | 'redo' | 'applyStroke' | 'erase' | 'select' | 'moveSelected' | 'deleteSelected' | 'setSelection'
  | 'selectRect' | 'moveSelection' | 'rotate' | 'rotateTool' | 'rotateSelected' | 'setShowGrid'>;

/**
 * useStore(): the whole state plus the actions; re-renders on every change.
 * useStore(sel, eq = shallowEqual): only the selected slice; re-renders when the slice changes.
 */
export function useStore(): StoreView;
export function useStore<T>(sel: (s: AppState) => T, eq?: (a: T, b: T) => boolean): T;
export function useStore<T>(sel?: (s: AppState) => T, eq: (a: T, b: T) => boolean = shallowEqual): StoreView | T {
  const store = usePlanner();
  const last = useRef<{ value: T } | null>(null);
  const getSnapshot = sel
    ? () => {
      const next = sel(store.getState());
      if (last.current && eq(last.current.value, next)) return last.current.value;
      last.current = { value: next };
      return next;
    }
    : store.getState;
  const value = useSyncExternalStore(store.subscribe, getSnapshot as () => AppState | T);
  return useMemo(() => {
    if (sel) return value as T;
    const state = value as AppState;
    return {
      ...state, store,
      selectItem: store.selectItem, setMode: store.setMode, togglePan: store.togglePan, toggleRect: store.toggleRect,
      toggleTool: store.toggleTool, toggleFavourite: store.toggleFavourite, moveFavourite: store.moveFavourite, setRectVariant: store.setRectVariant, setShowAllAoe: store.setShowAllAoe,
      setSeason: store.setSeason, undo: store.undo, redo: store.redo, applyStroke: store.applyStroke, erase: store.erase,
      select: store.select, moveSelected: store.moveSelected, deleteSelected: store.deleteSelected, setSelection: store.setSelection,
      selectRect: store.selectRect, moveSelection: store.moveSelection, rotate: store.rotate, rotateTool: store.rotateTool,
      rotateSelected: store.rotateSelected, setShowGrid: store.setShowGrid,
    };
  }, [value, store]);
}
