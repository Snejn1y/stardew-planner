/**
 * Map-level tile predicates, ported from GameLocation (Stardew Valley 1.6, .cache/decomp/sv/StardewValley/GameLocation.cs).
 * Each predicate has a `...With` form taking a property lookup, so rules can pass one that also
 * consults placed buildings (GameLocation.doesTileHaveProperty); the plain form reads the map only.
 */
import { getProp } from '../data/tileProps';
import type { FarmMap } from '../data/types';

export type PropLayer = keyof FarmMap['props'];
/** GameLocation.doesTileHaveProperty(x, y, name, layer): the value, or undefined for null. */
export type PropLookup = (layer: PropLayer, x: number, y: number, name: string) => string | undefined;

export const mapProps = (map: FarmMap): PropLookup => (layer, x, y, name) => getProp(map, layer, x, y, name);

/** GameLocation.isTileOnMap (layer 0 = Back size = map size). */
export function isTileOnMap(map: FarmMap, x: number, y: number): boolean {
  return x >= 0 && x < map.width && y >= 0 && y < map.height;
}

/** hasTileAt(x, y, "Back"); off-map tiles are null in xTile's TileArray. */
export function hasBackTile(map: FarmMap, x: number, y: number): boolean {
  return isTileOnMap(map, x, y) && map.hasBack[y * map.width + x] === 1;
}

function hasBuildingsTile(map: FarmMap, x: number, y: number): boolean {
  return isTileOnMap(map, x, y) && map.hasBuildingsTile[y * map.width + x] === 1;
}

/**
 * GameLocation.isTilePassable(Vector2) ~L2899: map only, tileset (TileIndexProperties) properties only.
 * Off-map tiles are null in xTile and therefore passable, exactly as in the game.
 */
export function isTilePassable(map: FarmMap, x: number, y: number): boolean {
  if (hasBackTile(map, x, y) && getProp(map, 'Back', x, y, 'Passable', { tileSheetOnly: true }) !== undefined) return false;
  if (hasBuildingsTile(map, x, y)
    && getProp(map, 'Buildings', x, y, 'Shadow', { tileSheetOnly: true }) === undefined
    && getProp(map, 'Buildings', x, y, 'Passable', { tileSheetOnly: true }) === undefined) return false;
  return true;
}

/** Bush.getBoundingBox width in tiles by Bush.size (1 tile high). */
function bushWidth(size: number): number {
  switch (size) {
    case 0: case 3: return 1;
    case 1: case 4: return 2;
    case 2: return 3;
    default: return 0;
  }
}

const bushTiles = new WeakMap<FarmMap, Set<number>>();
/**
 * A permanent map bush covers the tile (GameLocation.IsTileOccupiedBy: largeTerrainFeatures bounding box;
 * Bush.isPassable is false for everything but Junimos, so it blocks even when passables are ignored).
 */
export function isPermanentBushAt(map: FarmMap, x: number, y: number): boolean {
  let s = bushTiles.get(map);
  if (!s) {
    s = new Set();
    for (const b of map.permanentBushes) for (let i = 0; i < bushWidth(b.size); i++) s.add(b.y * 4096 + b.x + i);
    bushTiles.set(map, s);
  }
  return s.has(y * 4096 + x);
}

/** GameLocation.isWaterTile: Back "Water" property present. */
export function isWaterTileWith(prop: PropLookup, x: number, y: number): boolean {
  return prop('Back', x, y, 'Water') !== undefined;
}

export type PlaceableFailure = 'mapObstacle' | 'water' | 'noFurnitureHere';

/**
 * GameLocation.isTilePlaceable ~L7535 (Farm has no IsLocationSpecificPlacementRestriction; the farm is outdoors).
 * Returns why the tile is not placeable, or null.
 */
export function tilePlaceableFailure(map: FarmMap, prop: PropLookup, x: number, y: number, itemIsPassable: boolean): PlaceableFailure | null {
  if (!hasBackTile(map, x, y)) return 'mapObstacle';
  if (isWaterTileWith(prop, x, y)) return 'water';
  const noFurniture = prop('Back', x, y, 'NoFurniture');
  if (noFurniture !== undefined && (noFurniture === 'total' || !itemIsPassable)) return 'noFurnitureHere';
  return null;
}

/** GameLocation.isTilePlaceable, map only. Does not consider what occupies the tile. */
export function isTilePlaceable(map: FarmMap, x: number, y: number, itemIsPassable: boolean): boolean {
  return tilePlaceableFailure(map, mapProps(map), x, y, itemIsPassable) === null;
}

/** First check of GameLocation.isBuildable ~L17123: GetBuildableRectangle() (Empty = whole map). */
export function inBuildableRect(map: FarmMap, x: number, y: number): boolean {
  const r = map.buildableRect;
  return !r || (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

/**
 * Last part of GameLocation.isBuildable: Buildable "t"/"true" (any case), or Diggable present and Buildable not "f".
 * No vanilla farm map sets LooserBuildRestrictions, so that branch is not ported.
 */
export function buildablePropsAllow(prop: PropLookup, x: number, y: number): boolean {
  const buildable = (prop('Back', x, y, 'Buildable') ?? '').toLowerCase();
  if (buildable === 't' || buildable === 'true') return true;
  return prop('Back', x, y, 'Diggable') !== undefined && buildable !== 'f';
}

/**
 * Map part of GameLocation.isBuildable(tile, onlyNeedsToBePassable: false): the tile itself would accept a
 * building on an empty farm. Plan contents (buildings, objects, terrain features) are checked by the rules.
 */
export function isBuildableTile(map: FarmMap, x: number, y: number): boolean {
  if (!inBuildableRect(map, x, y) || !isTileOnMap(map, x, y)) return false;
  const prop = mapProps(map);
  if (tilePlaceableFailure(map, prop, x, y, false)) return false;
  if (isPermanentBushAt(map, x, y) || !isTilePassable(map, x, y)) return false;
  return buildablePropsAllow(prop, x, y);
}

/**
 * Map part of GameLocation.makeHoeDirt ~L13562: Back "Diggable" present and
 * !IsTileBlockedBy(tile, ~(Characters | Farmers)) — the map tile is passable (isTilePassable) and no permanent
 * bush covers it. What the plan puts on the tile (objects, terrain features, buildings) is checked by the rules.
 */
export function isDiggableWith(map: FarmMap, prop: PropLookup, x: number, y: number): boolean {
  return prop('Back', x, y, 'Diggable') !== undefined && isTilePassable(map, x, y) && !isPermanentBushAt(map, x, y);
}

export function isDiggable(map: FarmMap, x: number, y: number): boolean {
  return isDiggableWith(map, mapProps(map), x, y);
}
