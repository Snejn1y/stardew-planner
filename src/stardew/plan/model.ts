import type { Command } from '../../core/history';
import { randomUid } from '../../core/uid';
import type { Catalog, CatalogItem, FarmMap, FarmTypeId, Layer, Season } from '../data/types';

export interface Placement { uid: string; itemId: string; x: number; y: number }
export interface Plan { version: 1; name: string; farm: FarmTypeId; season: Season; placements: Placement[] }
export interface PlanIndex {
  /** Any placement whose footprint covers the tile (later placements win on overlap). */
  at(layer: Layer, x: number, y: number): Placement | undefined;
  byItem(itemId: string): Placement[];
}

const FARMS: readonly string[] = ['standard', 'riverland', 'forest', 'hilltop', 'wilderness', 'fourcorners', 'beach', 'meadowlands'];
const SEASONS: readonly string[] = ['spring', 'summer', 'fall', 'winter'];
const FARM_LABELS: Record<FarmTypeId, string> = {
  standard: 'Standard Farm', riverland: 'Riverland Farm', forest: 'Forest Farm', hilltop: 'Hill-top Farm',
  wilderness: 'Wilderness Farm', fourcorners: 'Four Corners Farm', beach: 'Beach Farm', meadowlands: 'Meadowlands Farm',
};

const itemMaps = new WeakMap<Catalog, Map<string, CatalogItem>>();
function itemMap(catalog: Catalog): Map<string, CatalogItem> {
  let m = itemMaps.get(catalog);
  if (!m) { m = new Map(catalog.items.map((i) => [i.id, i])); itemMaps.set(catalog, m); }
  return m;
}

/** Index key stride; larger than any farm map width. */
const STRIDE = 4096;
const key = (layer: Layer, x: number, y: number) => `${layer}:${y * STRIDE + x}`;

export function indexPlan(plan: Plan, catalog: Catalog): PlanIndex {
  const items = itemMap(catalog);
  const tiles = new Map<string, Placement>();
  const byItem = new Map<string, Placement[]>();
  for (const p of plan.placements) {
    const list = byItem.get(p.itemId);
    if (list) list.push(p); else byItem.set(p.itemId, [p]);
    const item = items.get(p.itemId);
    if (!item) continue;
    for (let dy = 0; dy < item.footprint.h; dy++) {
      for (let dx = 0; dx < item.footprint.w; dx++) tiles.set(key(item.layer, p.x + dx, p.y + dy), p);
    }
  }
  return {
    at: (layer, x, y) => tiles.get(key(layer, x, y)),
    byItem: (itemId) => byItem.get(itemId) ?? [],
  };
}

/** A PlanIndex updated in place: same answers as indexPlan for the plan after the same appends/removals. */
export interface LiveIndex extends PlanIndex {
  /** p was appended to the plan. */
  add(p: Placement): void;
  /** p was removed from the plan. */
  remove(p: Placement): void;
}

export function liveIndex(plan: Plan, catalog: Catalog): LiveIndex {
  const items = itemMap(catalog);
  const tiles = new Map<string, Placement[]>();
  const byItem = new Map<string, Placement[]>();
  const each = (p: Placement, fn: (k: string) => void) => {
    const item = items.get(p.itemId);
    if (!item) return;
    for (let dy = 0; dy < item.footprint.h; dy++) {
      for (let dx = 0; dx < item.footprint.w; dx++) fn(key(item.layer, p.x + dx, p.y + dy));
    }
  };
  const index: LiveIndex = {
    at: (layer, x, y) => { const l = tiles.get(key(layer, x, y)); return l?.[l.length - 1]; },
    byItem: (itemId) => byItem.get(itemId) ?? [],
    add(p) {
      const list = byItem.get(p.itemId);
      if (list) list.push(p); else byItem.set(p.itemId, [p]);
      each(p, (k) => { const l = tiles.get(k); if (l) l.push(p); else tiles.set(k, [p]); });
    },
    remove(p) {
      const drop = (m: Map<string, Placement[]>, k: string) => {
        const l = m.get(k);
        if (!l) return;
        const i = l.findIndex((q) => q.uid === p.uid);
        if (i >= 0) l.splice(i, 1);
        if (l.length === 0) m.delete(k);
      };
      drop(byItem, p.itemId);
      each(p, (k) => drop(tiles, k));
    },
  };
  for (const p of plan.placements) index.add(p);
  return index;
}

export function addCmd(p: Placement): Command<Plan> {
  return {
    apply: (s) => ({ ...s, placements: [...s.placements, p] }),
    revert: (s) => ({ ...s, placements: s.placements.filter((q) => q.uid !== p.uid) }),
  };
}

export function removeCmd(uid: string): Command<Plan> {
  // Remembers where the placement was so revert restores z-order.
  let removed: Placement | undefined;
  let at = -1;
  return {
    apply: (s) => {
      at = s.placements.findIndex((q) => q.uid === uid);
      if (at < 0) { removed = undefined; return s; }
      removed = s.placements[at];
      return { ...s, placements: s.placements.filter((_, i) => i !== at) };
    },
    revert: (s) => {
      if (!removed) return s;
      const list = s.placements.slice();
      list.splice(Math.min(at, list.length), 0, removed);
      return { ...s, placements: list };
    },
  };
}

export function moveCmd(uid: string, x: number, y: number): Command<Plan> {
  let prev: { x: number; y: number } | undefined;
  return {
    apply: (s) => {
      const cur = s.placements.find((q) => q.uid === uid);
      if (!cur) { prev = undefined; return s; }
      prev = { x: cur.x, y: cur.y };
      return { ...s, placements: s.placements.map((q) => (q.uid === uid ? { ...q, x, y } : q)) };
    },
    revert: (s) => {
      const back = prev;
      if (!back) return s;
      return { ...s, placements: s.placements.map((q) => (q.uid === uid ? { ...q, x: back.x, y: back.y } : q)) };
    },
  };
}

/** Swap a placement's item in place (rotating furniture: another rotation of the same item), keeping uid, tile and order. */
export function replaceItemCmd(uid: string, itemId: string): Command<Plan> {
  let prev: string | undefined;
  return {
    apply: (s) => {
      const cur = s.placements.find((q) => q.uid === uid);
      if (!cur) { prev = undefined; return s; }
      prev = cur.itemId;
      return { ...s, placements: s.placements.map((q) => (q.uid === uid ? { ...q, itemId } : q)) };
    },
    revert: (s) => {
      const back = prev;
      if (back === undefined) return s;
      return { ...s, placements: s.placements.map((q) => (q.uid === uid ? { ...q, itemId: back } : q)) };
    },
  };
}

export function newPlan(farm: FarmTypeId, map: FarmMap, catalog: Catalog, newUid: () => string = randomUid): Plan {
  const items = itemMap(catalog);
  const placements = map.defaultBuildings.map((b) => {
    const itemId = `(BLD)${b.typeId}`;
    if (!items.has(itemId)) throw new Error(`Default building ${itemId} missing from catalog (farm ${farm})`);
    return { uid: newUid(), itemId, x: b.x, y: b.y };
  });
  return { version: 1, name: `${FARM_LABELS[farm]} plan`, farm, season: 'spring', placements };
}

export function serialize(plan: Plan): string {
  return JSON.stringify(plan);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

export function deserialize(json: string, catalog: Catalog): { plan: Plan | null; dropped: string[]; error?: string } {
  const fail = (error: string) => ({ plan: null, dropped: [] as string[], error });
  try {
    let raw: unknown;
    try { raw = JSON.parse(json); } catch { return fail('Invalid JSON'); }
    if (!isRecord(raw)) return fail('Plan must be an object');
    if (raw.version !== 1) return fail(`Unsupported plan version: ${String(raw.version)}`);
    if (typeof raw.name !== 'string') return fail('Plan name must be a string');
    if (typeof raw.farm !== 'string' || !FARMS.includes(raw.farm)) return fail('Unknown farm type');
    if (typeof raw.season !== 'string' || !SEASONS.includes(raw.season)) return fail('Unknown season');
    if (!Array.isArray(raw.placements)) return fail('placements must be an array');

    const items = itemMap(catalog);
    const placements: Placement[] = [];
    const dropped = new Set<string>();
    for (const p of raw.placements) {
      if (!isRecord(p) || typeof p.uid !== 'string' || typeof p.itemId !== 'string' || !isInt(p.x) || !isInt(p.y)) {
        return fail('Malformed placement');
      }
      if (!items.has(p.itemId)) { dropped.add(p.itemId); continue; }
      placements.push({ uid: p.uid, itemId: p.itemId, x: p.x, y: p.y });
    }
    return {
      plan: { version: 1, name: raw.name, farm: raw.farm as FarmTypeId, season: raw.season as Season, placements },
      dropped: [...dropped],
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Unknown error');
  }
}
