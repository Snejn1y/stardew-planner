import type { FarmMap } from './types';

type PropMap = Pick<FarmMap, 'width' | 'props'> & { height?: number };
type LayerName = keyof FarmMap['props'];

function sources(map: PropMap, layer: LayerName, x: number, y: number) {
  if (x < 0 || y < 0 || x >= map.width || (map.height !== undefined && y >= map.height)) return undefined;
  return map.props[layer][y * map.width + x];
}

/**
 * Map part of GameLocation.doesTileHaveProperty: the per-tile property first, then (unless
 * ignoreTileSheet) the tileset property. Property names are case-sensitive, as in xTile.
 * tileSheetOnly reads only the tileset property (code that reads Tile.TileIndexProperties directly,
 * e.g. GameLocation.isTilePassable).
 */
export function getProp(
  map: PropMap, layer: LayerName, x: number, y: number, name: string,
  opts?: { ignoreTileSheet?: boolean; tileSheetOnly?: boolean },
): string | undefined {
  const s = sources(map, layer, x, y);
  if (!s) return undefined;
  if (!opts?.tileSheetOnly && s.tile && Object.hasOwn(s.tile, name)) return s.tile[name];
  if (!opts?.ignoreTileSheet && s.index && Object.hasOwn(s.index, name)) return s.index[name];
  return undefined;
}

/**
 * GameLocation.doesEitherTileOrTileIndexPropertyEqual: true if the tileset property or the per-tile
 * property equals `value` exactly (ordinal, case-sensitive string ==).
 */
export function eitherPropEquals(map: PropMap, layer: LayerName, x: number, y: number, name: string, value: string): boolean {
  const s = sources(map, layer, x, y);
  if (!s) return false;
  if (s.index && Object.hasOwn(s.index, name) && s.index[name] === value) return true;
  return !!s.tile && Object.hasOwn(s.tile, name) && s.tile[name] === value;
}
