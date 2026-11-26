/** Shared fixtures for the rule tests (real catalog + farm maps). */
import { readFileSync } from 'node:fs';
import type { Catalog, CatalogItem, FarmMap, FarmTypeId, TilePropSources } from '../../../src/stardew/data/types';
import { indexPlan, newPlan, type Placement, type Plan } from '../../../src/stardew/plan/model';
import type { RuleContext } from '../../../src/stardew/rules/place';
import { isBuildableTile, isDiggable } from '../../../src/stardew/rules/tiles';

export const catalog: Catalog = JSON.parse(readFileSync('public/game-data/stardew/catalog.json', 'utf8'));
export const loadFarm = (id: FarmTypeId): FarmMap => JSON.parse(readFileSync(`public/game-data/stardew/farms/${id}.json`, 'utf8'));
export const item = (id: string): CatalogItem => {
  const it = catalog.items.find((i) => i.id === id);
  if (!it) throw new Error(`missing catalog item ${id}`);
  return it;
};

let n = 0;
export const pl = (itemId: string, x: number, y: number): Placement => ({ uid: `t${n++}`, itemId, x, y });
export const ctxOf = (map: FarmMap, placements: Placement[]): RuleContext => {
  const plan: Plan = { version: 1, name: 't', farm: map.id, season: 'spring', placements };
  return { map, catalog, plan, index: indexPlan(plan, catalog) };
};
export const defaults = (map: FarmMap): Placement[] => newPlan(map.id, map, catalog, () => `d${n++}`).placements;
export const key = ([x, y]: [number, number]) => `${x},${y}`;
export const rectTiles = (x: number, y: number, w: number, h: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push([x + dx, y + dy]);
  return out;
};

/** Map with some Back properties replaced. */
export function withBack(map: FarmMap, edits: [number, number, TilePropSources][]): FarmMap {
  const Back = { ...map.props.Back };
  for (const [x, y, s] of edits) Back[y * map.width + x] = s;
  return { ...map, props: { ...map.props, Back } };
}

/** Tiles near the farm's default buildings (footprint + 3 tiles). */
function defaultTaken(map: FarmMap, catalogItem = item): Set<string> {
  const s = new Set<string>();
  for (const b of map.defaultBuildings) {
    const it = catalogItem(`(BLD)${b.typeId}`);
    for (const t of rectTiles(b.x - 3, b.y - 3, it.footprint.w + 6, it.footprint.h + 6)) s.add(key(t));
  }
  return s;
}

/** Top-left of a size×size area where every tile is diggable, buildable and away from the default buildings. */
export function findOpenArea(map: FarmMap, size: number): { x: number; y: number } {
  const taken = defaultTaken(map);
  for (let y = 1; y < map.height - size; y++) {
    for (let x = 1; x < map.width - size; x++) {
      const tiles = rectTiles(x, y, size, size);
      if (tiles.every(([tx, ty]) => isDiggable(map, tx, ty) && isBuildableTile(map, tx, ty) && !taken.has(key([tx, ty])))) return { x, y };
    }
  }
  throw new Error(`no open ${size}x${size} area on ${map.id}`);
}
