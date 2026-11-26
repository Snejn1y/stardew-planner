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
 * - trellisNoPath: trellis crops (Crop.raisedSeeds, impassable) can only be harvested from a neighbouring tile; a
 *   4-connected group of them with no walkable 4-neighbour (on the map, not water, not blocked) cannot be reached.
 *   One warning per group, listing its crops in plan order.
 */
import { growthBlockers } from './items';
import { isPermanentBushAt, isTileOnMap, isTilePassable, isWaterTileWith } from './tiles';
import { buildingBlocksTile, catalogItem, makeWorld, occupantsAt, terrainAt, type RuleContext, type World } from './world';

export type Warning =
  | { kind: 'onePerFarm'; itemId: string; uids: string[] }
  | { kind: 'fruitTreeBlocked'; uid: string }
  | { kind: 'treeGrowthBlocked'; uid: string }
  | { kind: 'doorBlocked'; uid: string; door: 'human' | 'animal' }
  | { kind: 'trellisNoPath'; uids: string[] };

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
  out.push(...trellisGroupsWithoutPath(w));
  return out;
}

const TILE_KEY = 4096;
const NEIGHBOURS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function trellisGroupsWithoutPath(w: World): Warning[] {
  const crops = new Map<number, string>(); // tile → uid
  for (const p of w.ctx.plan.placements) {
    const item = catalogItem(w.ctx.catalog, p.itemId);
    if (item?.kind === 'crop' && item.meta?.trellis === true) crops.set(p.y * TILE_KEY + p.x, p.uid);
  }
  const walkable = (x: number, y: number) =>
    isTileOnMap(w.ctx.map, x, y) && !isWaterTileWith(w.prop, x, y) && !walkBlocked(w, x, y);
  const order = new Map(w.ctx.plan.placements.map((p, i) => [p.uid, i]));
  const done = new Set<number>();
  const out: Warning[] = [];
  for (const start of crops.keys()) {
    if (done.has(start)) continue;
    const group: number[] = [start];
    done.add(start);
    let reachable = false;
    for (let i = 0; i < group.length; i++) {
      const x = group[i] % TILE_KEY, y = Math.floor(group[i] / TILE_KEY);
      for (const [dx, dy] of NEIGHBOURS) {
        const k = (y + dy) * TILE_KEY + x + dx;
        if (crops.has(k)) { if (!done.has(k)) { done.add(k); group.push(k); } } else if (!reachable && walkable(x + dx, y + dy)) reachable = true;
      }
    }
    if (!reachable) {
      const uids = group.map((k) => crops.get(k)!).sort((a, b) => order.get(a)! - order.get(b)!);
      out.push({ kind: 'trellisNoPath', uids });
    }
  }
  return out;
}
