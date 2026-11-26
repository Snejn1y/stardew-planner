/**
 * The plan seen as a GameLocation: which game entity each placement stands for, and the lookups
 * GameLocation makes over them (getBuildingAt, doesTileHaveProperty, objects / furniture / terrainFeatures).
 * Sources: .cache/decomp/sv/StardewValley/GameLocation.cs, StardewValley.Buildings/Building.cs,
 * StardewValley.Buildings/GreenhouseBuilding.cs, StardewValley.GameData/Buildings/BuildingData.cs.
 */
import type { Catalog, CatalogItem, FarmMap } from '../data/types';
import type { Placement, Plan, PlanIndex } from '../plan/model';
import { getProp } from '../data/tileProps';
import { isPermanentBushAt, isTilePassable, type PropLayer, type PropLookup } from './tiles';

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

/** Farmhouse, Greenhouse (catalog meta.movableOnly): the game never builds another; the farm's own one can only be moved. */
export function isMovableOnly(item: CatalogItem | undefined): boolean {
  return item?.meta?.movableOnly === true;
}

const buildingLists = new WeakMap<PlanIndex, PlacedBuilding[]>();
/** The plan's buildings in plan order, built once per index (a live index keeps it in step via stacksAdded/Removed). */
function buildingsOf(ctx: RuleContext): PlacedBuilding[] {
  let list = buildingLists.get(ctx.index);
  if (list) return list;
  list = [];
  for (const p of ctx.plan.placements) {
    const item = catalogItem(ctx.catalog, p.itemId);
    if (item?.kind === 'building') list.push({ p, item });
  }
  buildingLists.set(ctx.index, list);
  return list;
}

const worlds = new WeakMap<RuleContext, Map<string | undefined, World>>();
/**
 * The World for a context, cached per (ctx, ignoreUid): canPlace runs once per tile of a stroke or rectangle preview,
 * so it must not rescan the plan. A context's plan and index only change together (indexPlan per plan, or a live
 * index kept in step), and the cached building list follows the index.
 */
export function makeWorld(ctx: RuleContext, ignoreUid?: string): World {
  let m = worlds.get(ctx);
  if (!m) { m = new Map(); worlds.set(ctx, m); }
  const hit = m.get(ignoreUid);
  if (hit) return hit;
  const world: World = { ctx, ignoreUid, buildings: buildingsOf(ctx), prop: () => undefined };
  world.prop = (layer, x, y, name) => tileProp(world, layer, x, y, name);
  m.set(ignoreUid, world);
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

/** The terrain feature a placement stands for (GameLocation.terrainFeatures holds at most one per tile). */
export type TerrainKind = 'flooring' | 'hoedirt' | 'grass' | 'tree' | 'fruitTree' | 'bush';

/** What a non-building placement is in the game. */
export type Occupant = { p: Placement; item: CatalogItem; passable: boolean } & (
  | { as: 'object' }      // GameLocation.objects (big craftables, objects, fences)
  | { as: 'furniture' }   // GameLocation.furniture
  // GameLocation.terrainFeatures. A crop is its tile's HoeDirt with crop != null (HoeDirt.isPassable: false only under
  // raised/trellis seeds). The tea bush is a Bush stored in terrainFeatures (Object.placementAction), not largeTerrainFeatures.
  | { as: 'terrain'; tf: TerrainKind; crop: boolean }
);

const TERRAIN: Partial<Record<CatalogItem['kind'], TerrainKind>> = {
  flooring: 'flooring', hoedirt: 'hoedirt', crop: 'hoedirt', wildTree: 'tree', fruitTree: 'fruitTree', bush: 'bush',
};

function occupantOf(p: Placement, item: CatalogItem): Occupant | undefined {
  const base = { p, item, passable: item.passable };
  switch (item.kind) {
    case 'object':
      // Grass starters place a Grass terrain feature (Grass.isPassable: true).
      return item.meta?.terrainFeature === 'grass' ? { ...base, as: 'terrain', tf: 'grass', crop: false } : { ...base, as: 'object' };
    case 'fence': return { ...base, as: 'object' };
    case 'furniture': return { ...base, as: 'furniture' };
    case 'building': return undefined;
    default: {
      const tf = TERRAIN[item.kind];
      return tf ? { ...base, as: 'terrain', tf, crop: item.kind === 'crop' } : undefined;
    }
  }
}

const TILE = 4096; // tile key stride, larger than any farm map
const stacks = new WeakMap<PlanIndex, Map<number, Occupant[]>>();
/** Every non-building placement covering each tile, in plan order (several may share a tile, e.g. a tapper on a tree). */
function tileStacks(ctx: RuleContext): Map<number, Occupant[]> {
  let m = stacks.get(ctx.index);
  if (m) return m;
  m = new Map();
  for (const p of ctx.plan.placements) {
    const item = catalogItem(ctx.catalog, p.itemId);
    const o = item && occupantOf(p, item);
    if (!o) continue;
    for (let dy = 0; dy < item.footprint.h; dy++) {
      for (let dx = 0; dx < item.footprint.w; dx++) {
        const k = (p.y + dy) * TILE + p.x + dx;
        const list = m.get(k);
        if (list) list.push(o); else m.set(k, [o]);
      }
    }
  }
  stacks.set(ctx.index, m);
  return m;
}

/**
 * For a ctx whose index is updated in place (plan/model liveIndex): keep the cached occupant stacks and building list in step.
 * Call after ctx.plan and ctx.index already reflect the change. No cache yet → nothing to do (built lazily).
 */
export function stacksAdded(ctx: RuleContext, p: Placement): void {
  const m = stacks.get(ctx.index);
  const item = catalogItem(ctx.catalog, p.itemId);
  if (item?.kind === 'building') buildingLists.get(ctx.index)?.push({ p, item });
  const o = item && occupantOf(p, item);
  if (!m || !o) return;
  for (let dy = 0; dy < item.footprint.h; dy++) {
    for (let dx = 0; dx < item.footprint.w; dx++) {
      const k = (p.y + dy) * TILE + p.x + dx;
      const list = m.get(k);
      if (list) list.push(o); else m.set(k, [o]);
    }
  }
}

export function stacksRemoved(ctx: RuleContext, p: Placement): void {
  const m = stacks.get(ctx.index);
  const item = catalogItem(ctx.catalog, p.itemId);
  const list = buildingLists.get(ctx.index);
  const bi = list ? list.findIndex((b) => b.p.uid === p.uid) : -1;
  if (list && bi >= 0) list.splice(bi, 1);
  if (!m || !item) return;
  for (let dy = 0; dy < item.footprint.h; dy++) {
    for (let dx = 0; dx < item.footprint.w; dx++) {
      const k = (p.y + dy) * TILE + p.x + dx;
      const list = m.get(k)?.filter((o) => o.p.uid !== p.uid);
      if (!list) continue;
      if (list.length) m.set(k, list); else m.delete(k);
    }
  }
}

/** The non-building occupants of a tile, excluding the moving placement. */
export function occupantsAt(w: World, x: number, y: number): Occupant[] {
  const list = tileStacks(w.ctx).get(y * TILE + x) ?? [];
  return w.ignoreUid === undefined ? list : list.filter((o) => o.p.uid !== w.ignoreUid);
}

export type TerrainOccupant = Extract<Occupant, { as: 'terrain' }>;

/**
 * terrainFeatures[tile]: the tile's one terrain feature. A crop merges with the HoeDirt under it; anything else
 * (tree, bush, grass, flooring) wins over HoeDirt (a wild tree planted on HoeDirt replaces it).
 */
export function terrainAt(w: World, x: number, y: number): TerrainOccupant | undefined {
  let other: TerrainOccupant | undefined, dirt: TerrainOccupant | undefined;
  for (const o of occupantsAt(w, x, y)) {
    if (o.as !== 'terrain') continue;
    if (o.tf !== 'hoedirt') other = o;
    else if (!dirt || o.crop) dirt = o;
  }
  return other ?? dirt;
}

/** objects[tile]. */
export function objectAt(w: World, x: number, y: number): Occupant | undefined {
  return occupantsAt(w, x, y).find((o) => o.as === 'object');
}

/** CollisionMask flags that can matter on a planned farm (no farmers, characters or location-specific occupants). */
export const Mask = { Objects: 1, Furniture: 2, TerrainFeatures: 4, Flooring: 8, Buildings: 16, All: 31 } as const;

/**
 * GameLocation.IsTileOccupiedBy ~L7349 (ignorePassables: occupants of those types only count when impassable).
 * Returns occupied, mapObstacle for a permanent map bush (largeTerrainFeatures; Bush.isPassable is false), or null.
 */
export function tileOccupiedBy(w: World, x: number, y: number, mask: number = Mask.All, ignorePassables = 0): 'occupied' | 'mapObstacle' | null {
  const counts = (flag: number, passable: boolean) => (mask & flag) !== 0 && ((ignorePassables & flag) === 0 || !passable);
  const occ = occupantsAt(w, x, y);
  if (occ.some((o) => o.as === 'object' && counts(Mask.Objects, o.passable))) return 'occupied';
  if (occ.some((o) => o.as === 'furniture' && counts(Mask.Furniture, o.passable))) return 'occupied';
  if ((mask & Mask.TerrainFeatures) && isPermanentBushAt(w.ctx.map, x, y)) return 'mapObstacle';
  const tf = terrainAt(w, x, y);
  if (tf && counts(tf.tf === 'flooring' ? Mask.Flooring : Mask.TerrainFeatures, tf.passable)) return 'occupied';
  if (mask & Mask.Buildings) {
    const ignore = (ignorePassables & Mask.Buildings) !== 0;
    if (w.buildings.some((b) => !isMoving(w, b) && (ignore ? !buildingTilePassable(b, x, y) : occupiesTile(b, x, y)))) return 'occupied';
  }
  return null;
}

/** GameLocation.IsTileBlockedBy ~L7335: occupied, or the map tile is impassable. */
export function tileBlockedBy(w: World, x: number, y: number, mask: number = Mask.All, ignorePassables = 0): 'occupied' | 'mapObstacle' | null {
  return tileOccupiedBy(w, x, y, mask, ignorePassables) ?? (isTilePassable(w.ctx.map, x, y) ? null : 'mapObstacle');
}

/** C# bool.TryParse (case-insensitive, surrounding whitespace allowed). */
function parseBool(s: string): boolean | null {
  const t = s.trim().toLowerCase();
  return t === 'true' ? true : t === 'false' ? false : null;
}

/**
 * GameLocation.IsNoSpawnTile ~L13130. 'prop' when the Back NoSpawn property denies (Grass/Tree match the type;
 * any other value unless it parses as false), 'building' when only getBuildingAt(tile) does.
 */
export function noSpawnAt(w: World, x: number, y: number, type: 'All' | 'Grass' | 'Tree', ignoreTileSheet = false): 'prop' | 'building' | null {
  const text = tileProp(w, 'Back', x, y, 'NoSpawn', ignoreTileSheet);
  if (text === 'Grass' || text === 'Tree') {
    if (type === text) return 'prop';
  } else if (text !== undefined) {
    const parsed = parseBool(text);
    if (parsed === null || parsed) return 'prop';
  }
  return getBuildingAt(w, x, y) ? 'building' : null;
}
