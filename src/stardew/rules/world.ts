/**
 * The plan seen as a GameLocation: which game entity each placement stands for, and the lookups
 * GameLocation makes over them (getBuildingAt, doesTileHaveProperty, objects / furniture / terrainFeatures).
 * Sources: .cache/decomp/sv/StardewValley/GameLocation.cs, StardewValley.Buildings/Building.cs,
 * StardewValley.Buildings/GreenhouseBuilding.cs, StardewValley.GameData/Buildings/BuildingData.cs.
 */
import type { Catalog, CatalogItem, FarmMap } from '../data/types';
import type { Placement, Plan, PlanIndex } from '../plan/model';
import { getProp } from '../data/tileProps';
import type { PropLayer, PropLookup } from './tiles';

export interface RuleContext { map: FarmMap; catalog: Catalog; plan: Plan; index: PlanIndex }

export interface PlacedBuilding { p: Placement; item: CatalogItem }
export interface World {
  ctx: RuleContext;
  /** Placement being moved (Building.isMoving / excluded from the farm), if any. */
  ignoreUid?: string;
  /** Buildings in plan order (= GameLocation.buildings order), including the moving one. */
  buildings: PlacedBuilding[];
  prop: PropLookup;
}

const itemMaps = new WeakMap<Catalog, Map<string, CatalogItem>>();
export function catalogItem(catalog: Catalog, id: string): CatalogItem | undefined {
  let m = itemMaps.get(catalog);
  if (!m) { m = new Map(catalog.items.map((i) => [i.id, i])); itemMaps.set(catalog, m); }
  return m.get(id);
}

export function makeWorld(ctx: RuleContext, ignoreUid?: string): World {
  const buildings: PlacedBuilding[] = [];
  for (const p of ctx.plan.placements) {
    const item = catalogItem(ctx.catalog, p.itemId);
    if (item?.kind === 'building') buildings.push({ p, item });
  }
  const world: World = { ctx, ignoreUid, buildings, prop: () => undefined };
  world.prop = (layer, x, y, name) => tileProp(world, layer, x, y, name);
  return world;
}

/** Building.occupiesTile(tile) (applyTilePropertyRadius: false): the footprint rectangle. */
export function occupiesTile(b: PlacedBuilding, x: number, y: number): boolean {
  return x >= b.p.x && x < b.p.x + b.item.footprint.w && y >= b.p.y && y < b.p.y + b.item.footprint.h;
}

const blockedSets = new WeakMap<CatalogItem, Set<string>>();
/**
 * Building.isTilePassable for a finished building. CatalogItem.blocked already holds the CollisionMap 'X' tiles
 * inside footprint + AdditionalTilePropertyRadius; without it, exactly the footprint blocks (BuildingData.IsTilePassable).
 */
export function buildingTilePassable(b: PlacedBuilding, x: number, y: number): boolean {
  if (!b.item.blocked) return !occupiesTile(b, x, y);
  let s = blockedSets.get(b.item);
  if (!s) { s = new Set(b.item.blocked.map(([bx, by]) => `${bx},${by}`)); blockedSets.set(b.item, s); }
  return !s.has(`${x - b.p.x},${y - b.p.y}`);
}

const isMoving = (w: World, b: PlacedBuilding) => b.p.uid === w.ignoreUid;

/**
 * GameLocation.getBuildingAt ~L16578: the first building (moving or not) whose footprint covers the tile or
 * that is impassable there. Callers skip a moving result, as isBuildable does.
 */
export function getBuildingAt(w: World, x: number, y: number): PlacedBuilding | undefined {
  return w.buildings.find((b) => occupiesTile(b, x, y) || !buildingTilePassable(b, x, y));
}

/** IsTileOccupiedBy, Buildings flag with Buildings ignored-when-passable: a non-moving building is impassable here. */
export function buildingBlocksTile(w: World, x: number, y: number): boolean {
  return w.buildings.some((b) => !isMoving(w, b) && !buildingTilePassable(b, x, y));
}

type Found = { value: string | undefined } | null;

const GREENHOUSE = 'StardewValley.Buildings.GreenhouseBuilding';

/** GreenhouseBuilding.doesTileHaveProperty override (CanDrawEntranceTiles() is always true). */
function greenhouseProp(b: PlacedBuilding, x: number, y: number, layer: PropLayer, name: string): Found {
  if (layer !== 'Back') return null;
  const tx = b.p.x, ty = b.p.y, w = b.item.footprint.w, h = b.item.footprint.h;
  const [dx, dy] = b.item.doors?.human ?? [-1, -1];
  const inArea = (x >= tx - 1 && x <= tx + w - 1 && y <= ty + h && y >= ty)
    || (x >= tx + 1 && x <= tx + w - 2 && y === ty + h + 1);
  if (!inArea) return null;
  if (x >= tx + dx - 1 && x <= tx + dx + 1 && y <= ty + h + 1 && y >= ty + dy + 1) {
    switch (name) {
      case 'Type': return { value: 'Stone' };
      case 'NoSpawn': return { value: 'All' };
      case 'Buildable': return { value: undefined };
    }
  }
  switch (name) {
    case 'Buildable': return { value: 'T' };
    case 'NoSpawn': return { value: 'Tree' };
    case 'Diggable': return { value: undefined };
  }
  return null;
}

/**
 * Building.doesTileHaveProperty: BuildingData.HasPropertyAtTile (later TileProperties entries win), then
 * NoSpawn=All on the Back footprint. A null data value is a hit with no value.
 */
function buildingProp(b: PlacedBuilding, x: number, y: number, layer: PropLayer, name: string): Found {
  if (b.item.meta?.buildingType === GREENHOUSE) {
    const g = greenhouseProp(b, x, y, layer, name);
    if (g) return g;
  }
  const rx = x - b.p.x, ry = y - b.p.y;
  let hit: Found = null;
  for (const g of b.item.tileProperties ?? []) {
    if (g.layer === layer && rx >= g.x && rx < g.x + g.w && ry >= g.y && ry < g.y + g.h && Object.hasOwn(g.props, name)) {
      hit = { value: g.props[name] ?? undefined };
    }
  }
  if (hit) return hit;
  if (name === 'NoSpawn' && layer === 'Back' && occupiesTile(b, x, y)) return { value: 'All' };
  return null;
}

/**
 * GameLocation.doesTileHaveProperty ~L13158 over the plan: non-moving buildings first (in order), then the map
 * unless a building's footprint covers the tile. Furniture properties come only from beds, which the farm
 * never holds. The game only asks a building within footprint + AdditionalTilePropertyRadius; every vanilla
 * TileProperties area and the Greenhouse override lie inside that radius, so the radius is not needed here.
 */
export function tileProp(w: World, layer: PropLayer, x: number, y: number, name: string, ignoreTileSheet = false): string | undefined {
  let hidden = false;
  for (const b of w.buildings) {
    if (isMoving(w, b)) continue;
    const f = buildingProp(b, x, y, layer, name);
    if (f) return f.value;
    hidden ||= occupiesTile(b, x, y);
  }
  if (hidden) return undefined;
  return getProp(w.ctx.map, layer, x, y, name, { ignoreTileSheet });
}

/** What a non-building placement is in the game. */
export type Occupant =
  | { as: 'object'; passable: boolean }      // GameLocation.objects (big craftables, objects, fences)
  | { as: 'furniture'; passable: boolean }   // GameLocation.furniture
  | { as: 'terrain'; passable: boolean; crop: boolean }; // GameLocation.terrainFeatures (flooring, HoeDirt ± crop, Grass, Tree, FruitTree, tea Bush)

function occupantOf(item: CatalogItem): Occupant | undefined {
  switch (item.kind) {
    case 'object':
      // Grass starters place a Grass terrain feature (Grass.isPassable: true).
      return item.meta?.terrainFeature === 'grass' ? { as: 'terrain', passable: true, crop: false } : { as: 'object', passable: item.passable };
    case 'fence': return { as: 'object', passable: item.passable };
    case 'furniture': return { as: 'furniture', passable: item.passable };
    // HoeDirt.isPassable: false only under raised (trellis) seeds.
    case 'crop': return { as: 'terrain', passable: item.passable, crop: true };
    case 'flooring': case 'hoedirt': case 'wildTree': case 'fruitTree': case 'bush':
      return { as: 'terrain', passable: item.passable, crop: false };
    default: return undefined;
  }
}

/** The non-building occupants of a tile (main layer, then ground layer), excluding the moving placement. */
export function occupantsAt(w: World, x: number, y: number): Occupant[] {
  const out: Occupant[] = [];
  for (const layer of ['main', 'ground'] as const) {
    const p = w.ctx.index.at(layer, x, y);
    if (!p || p.uid === w.ignoreUid) continue;
    const item = catalogItem(w.ctx.catalog, p.itemId);
    const o = item && occupantOf(item);
    if (o) out.push(o);
  }
  return out;
}
