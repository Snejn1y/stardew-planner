/**
 * The tiles an item affects, as the game measures them (catalog Aoe, built by the extractor from):
 * sprinklers Object.GetSprinklerTiles (.cache/decomp/sv/StardewValley/Object.cs L1701; radius > 0 includes the
 * sprinkler's own tile), scarecrows Farm.addCrows `Vector2.Distance(scarecrow, crop) < radius`, bee houses
 * Utility.findCloseFlower(range 5) (|dx| + |dy| <= 5), Junimo huts JunimoHut.areThereMatureCropsWithinRadius loop bounds.
 * Pressure Nozzle is not modelled. Tiles off the map are dropped.
 */
import type { CatalogItem, FarmMap } from '../data/types';
import { isTileOnMap } from './tiles';

export function aoeTiles(item: CatalogItem, x: number, y: number, map: FarmMap): [number, number][] {
  const aoe = item.aoe;
  if (!aoe) return [];
  const out: [number, number][] = [];
  const add = (tx: number, ty: number) => { if (isTileOnMap(map, tx, ty)) out.push([tx, ty]); };
  switch (aoe.kind) {
    case 'tiles':
      for (const [dx, dy] of aoe.tiles) add(x + dx, y + dy);
      break;
    case 'radius': {
      const r = Math.ceil(aoe.r);
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          // Squared Euclidean distance against r² keeps the comparison exact.
          const d = aoe.metric === 'euclid' ? dx * dx + dy * dy : Math.abs(dx) + Math.abs(dy);
          const lim = aoe.metric === 'euclid' ? aoe.r * aoe.r : aoe.r;
          if (aoe.strict ? d < lim : d <= lim) add(x + dx, y + dy);
        }
      }
      break;
    }
    case 'square':
      for (let dy = aoe.minY; dy <= aoe.maxY; dy++) for (let dx = aoe.minX; dx <= aoe.maxX; dx++) add(x + dx, y + dy);
      break;
  }
  return out;
}
