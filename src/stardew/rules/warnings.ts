/**
 * Placeable but limited or not working: the game allows these placements, so they are warnings, never rejections.
 * - onePerFarm: global-effect buildings (catalog onePerFarm) beyond one; the Mini-Obelisk beyond meta.maxPerFarm
 *   (Object.placementAction refuses a third, "OnlyPlaceTwo" — a per-farm limit, so it only warns).
 * - fruitTreeBlocked: FruitTree.IsGrowthBlocked (.cache/decomp/sv/StardewValley.TerrainFeatures/FruitTree.cs L464) — the
 *   sapling will not grow (FruitTree.dayUpdate). Placing a sapling there is refused; this arises when the blocker is
 *   placed after the tree.
 * - treeGrowthBlocked: Tree.IsGrowthBlockedByNearbyTree (Tree.cs L797) — a wild tree cannot pass stage 4 while a
 *   full-grown Tree's bounding box (its tile) lies in its 3x3; every wild tree with another in its 3x3 is reported.
 * - doorBlocked: human door — the tile below the door (where the farmer stands to use it; the same tile
 *   buildStructure requires passable) is not walkable; animal door — every tile of the row below the AnimalDoor rect
 *   is not walkable (animals pass through the door rect extended one tile down, GameLocation.isCollidingPosition;
 *   Utility.spreadAnimalsAround starts there). A 48px animal fits through any one free tile.
 */
import { growthBlockers } from './items';
import { isPermanentBushAt, isTilePassable } from './tiles';
import { buildingBlocksTile, catalogItem, makeWorld, occupantsAt, terrainAt, type RuleContext, type World } from './world';

export type Warning =
  | { kind: 'onePerFarm'; itemId: string; uids: string[] }
  | { kind: 'fruitTreeBlocked'; uid: string }
  | { kind: 'treeGrowthBlocked'; uid: string }
  | { kind: 'doorBlocked'; uid: string; door: 'human' | 'animal' };

/** Whether a farmer or animal cannot stand on the tile: impassable map tile, map bush, building collision or any impassable placement. */
function walkBlocked(w: World, x: number, y: number): boolean {
  return !isTilePassable(w.ctx.map, x, y) || isPermanentBushAt(w.ctx.map, x, y) || buildingBlocksTile(w, x, y)
    || occupantsAt(w, x, y).some((o) => !o.passable);
}

export function planWarnings(ctx: RuleContext): Warning[] {
  const w = makeWorld(ctx);
  const out: Warning[] = [];

  const seen = new Set<string>();
  for (const p of ctx.plan.placements) {
    if (seen.has(p.itemId)) continue;
    seen.add(p.itemId);
    const item = catalogItem(ctx.catalog, p.itemId);
    const max = typeof item?.meta?.maxPerFarm === 'number' ? item.meta.maxPerFarm : item?.onePerFarm ? 1 : Infinity;
    const all = ctx.index.byItem(p.itemId);
    if (all.length > max) out.push({ kind: 'onePerFarm', itemId: p.itemId, uids: all.map((q) => q.uid) });
  }

  for (const p of ctx.plan.placements) {
    const item = catalogItem(ctx.catalog, p.itemId);
    if (!item) continue;
    if (item.kind === 'fruitTree' && growthBlockers(w, p.x, p.y).length > 0) out.push({ kind: 'fruitTreeBlocked', uid: p.uid });
    if (item.kind === 'wildTree') {
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) {
        for (let dx = -1; dx <= 1 && !near; dx++) {
          if ((dx || dy) && terrainAt(w, p.x + dx, p.y + dy)?.tf === 'tree') near = true;
        }
      }
      if (near) out.push({ kind: 'treeGrowthBlocked', uid: p.uid });
    }
    if (item.kind === 'building') {
      const human = item.doors?.human;
      if (human && walkBlocked(w, p.x + human[0], p.y + human[1] + 1)) out.push({ kind: 'doorBlocked', uid: p.uid, door: 'human' });
      const animal = item.doors?.animal;
      if (animal) {
        const dw = Number(item.meta?.animalDoorW ?? 1), dh = Number(item.meta?.animalDoorH ?? 1);
        let open = false;
        for (let i = 0; i < dw && !open; i++) open = !walkBlocked(w, p.x + animal[0] + i, p.y + animal[1] + dh);
        if (!open) out.push({ kind: 'doorBlocked', uid: p.uid, door: 'animal' });
      }
    }
  }
  return out;
}
