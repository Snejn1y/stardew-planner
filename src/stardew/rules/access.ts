/**
 * CarpenterMenu.ConfirmBuildingAccessibility / VerifyTileAccessibility
 * (.cache/decomp/sv/StardewValley.Menus/CarpenterMenu.cs ~L713-813): moving the Farmhouse needs a walkable
 * path from the tile below its door to any map warp except the FarmCave one. Only map passability, the
 * Farmhouse's own collision at the new spot, other buildings' collision and large terrain features (bushes)
 * block the path; objects, fences, furniture and terrain features do not (the game does not check them).
 * A planted tea bush is a Bush (a LargeTerrainFeature subclass) but Object.placementAction stores it in
 * terrainFeatures (`location.terrainFeatures.Add(vector, new Bush(vector, 3, location))`, Object.cs ~L6952), so it is
 * not in largeTerrainFeatures and does not block here either.
 */
import type { CatalogItem } from '../data/types';
import { isPermanentBushAt, isTileOnMap, isTilePassable } from './tiles';
import { buildingTilePassable, getBuildingAt, type World } from './world';

export function confirmBuildingAccessibility(w: World, item: CatalogItem, x: number, y: number): boolean {
  const door = item.doors?.human;
  if (!door) return true; // humanDoor (-1,-1): the start tile is checked like any other; vanilla Farmhouse has a door
  const map = w.ctx.map;
  const self = { p: { uid: '', itemId: item.id, x, y }, item };
  const verify = (tx: number, ty: number): boolean => {
    if (!isTilePassable(map, tx, ty)) return false;
    // buildingToMove.isTilePassable at the same offset from its new position.
    if (!buildingTilePassable(self, tx, ty)) return false;
    const b = getBuildingAt(w, tx, ty);
    if (b && b.p.uid !== w.ignoreUid && !buildingTilePassable(b, tx, ty)) return false;
    // resourceClumps: none in a clean farm; largeTerrainFeatures: the permanent bushes.
    return !isPermanentBushAt(map, tx, ty);
  };

  const exits = new Set(map.warps.filter((wp) => wp.target !== 'FarmCave').map((wp) => `${wp.x},${wp.y}`));
  const start: [number, number] = [x + door[0], y + door[1] + 1];
  const seen = new Set<string>([`${start[0]},${start[1]}`]);
  const stack: [number, number][] = [start];
  while (stack.length > 0) {
    const [px, py] = stack.pop()!;
    if (exits.has(`${px},${py}`)) return true;
    if (isTileOnMap(map, px, py) && verify(px, py)) {
      for (const [nx, ny] of [[px + 1, py], [px - 1, py], [px, py - 1], [px, py + 1]] as [number, number][]) {
        const k = `${nx},${ny}`;
        if (!seen.has(k)) { seen.add(k); stack.push([nx, ny]); }
      }
    }
  }
  return false;
}
