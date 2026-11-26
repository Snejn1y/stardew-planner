/**
 * canPlace for every non-building kind: the game's Utility.playerCanPlaceItemHere → item.canBePlacedHere(location,
 * tile, CollisionMask.All) → item.placementAction(...) chain, ported from
 * .cache/decomp/sv/StardewValley/Object.cs (canBePlacedHere ~L5768, canPlaceWildTreeSeed ~L6074, placementAction ~L6225),
 * StardewValley.Objects/Furniture.cs (canBePlacedHere ~L1331, GetAdditionalFurniturePlacementStatus ~L1470),
 * StardewValley/GameLocation.cs (CanItemBePlacedHere ~L7297, makeHoeDirt ~L13560),
 * StardewValley.TerrainFeatures/FruitTree.cs (IsTooCloseToAnotherTree L443, IsGrowthBlocked L464),
 * StardewValley.Objects/CrabPot.cs (IsValidCrabPotLocationTile L146).
 *
 * Not ported, because a plan cannot hold what they need: farmers/NPCs/animals, seasons (not placement rules here),
 * garden-pot contents, and the "drop onto a table" branches (see canPlaceFurniture).
 * Plant rules (Data/* PlantableLocationRules) are applied by the catalog extractor: every catalog plant is allowed on
 * the farm's ground, and CanPlantTreesHere / CanPlantSeedsHere are true on a Farm.
 */
import type { CatalogItem } from '../data/types';
import { eitherPropEquals } from '../data/tileProps';
import { Failures, type PlacementCheck, type RejectReason } from './check';
import { isTileOnMap, isWaterTileWith, tilePlaceableFailure } from './tiles';
import {
  Mask, getBuildingAt, noSpawnAt, objectAt, occupantsAt, terrainAt, tileBlockedBy, tileOccupiedBy, type World,
} from './world';

/**
 * GameLocation.CanItemBePlacedHere(tile, itemIsPassable, collisionMask) with the default ignorePassables
 * (~Objects: every passable occupant but objects is ignored). Returns why it fails, or null.
 */
function canItemBePlacedHere(w: World, x: number, y: number, itemIsPassable: boolean, mask: number = Mask.All): RejectReason | null {
  const map = w.ctx.map;
  if (!isTileOnMap(map, x, y)) return 'outOfBounds';
  const placeable = tilePlaceableFailure(map, w.prop, x, y, itemIsPassable);
  if (placeable) return placeable;
  if (terrainAt(w, x, y)?.crop) return 'occupied'; // GetHoeDirtAtTile(tile)?.crop != null
  const blocked = tileBlockedBy(w, x, y, mask, Mask.All & ~Mask.Objects);
  if (blocked) return blocked;
  // itemIsPassable && getBuildingAt(tile)?.GetData()?.AllowsFlooringUnderneath == false (the Well).
  if (itemIsPassable && getBuildingAt(w, x, y)?.item.allowsFlooringUnderneath === false) return 'occupied';
  return null;
}

/** Object.canBePlacedHere default branch: CanItemBePlacedHere(tile, isPassable(), mask). */
function canPlaceObject(w: World, item: CatalogItem, x: number, y: number): RejectReason | null {
  // The default branch first looks for a table under `tile * 64f * 64f` (a game bug: pixels scaled twice), which
  // only ever hits a table covering tile (0,0); not ported.
  const r = canItemBePlacedHere(w, x, y, item.passable);
  if (r) return r;
  // placementAction: IsSprinkler() && doesTileHavePropertyNoNull("NoSprinklers", "Back") == "T". Only sprinklers
  // carry a tile-list AOE (Object.GetSprinklerTiles).
  if (item.aoe?.kind === 'tiles' && w.prop('Back', x, y, 'NoSprinklers') === 'T') return 'noSprinklersHere';
  // placementAction for torches, signs, chests and fences refuses objects.ContainsKey(tile): CanItemBePlacedHere
  // already refused any object there. The Mini-Obelisk's two-per-farm limit only warns (warnings.ts).
  return null;
}

/** Grass starters: CanItemBePlacedHere(tile, isPassable: true), then placementAction refuses any object or terrain feature. */
function canPlaceGrass(w: World, x: number, y: number): RejectReason | null {
  return canItemBePlacedHere(w, x, y, true) ?? (objectAt(w, x, y) || terrainAt(w, x, y) ? 'occupied' : null);
}

/**
 * Tappers: Object.canBePlacedHere accepts only `terrainFeatures[tile] is Tree` with WildTreeData.CanBeTapped and no
 * object; otherwise the default branch may accept the tile but placementAction then refuses it (no tree).
 * Planned trees are full-grown (growthStage >= 5, no stump), as placementAction requires.
 */
function canPlaceTapper(w: World, x: number, y: number): RejectReason | null {
  if (!isTileOnMap(w.ctx.map, x, y)) return 'outOfBounds';
  const t = terrainAt(w, x, y);
  if (t?.tf !== 'tree' || !t.item.meta?.canBeTapped) return 'needsTree';
  return objectAt(w, x, y) ? 'occupied' : null;
}

/** Crab pots: CrabPot.IsValidCrabPotLocationTile (no other tile checks at all). */
function canPlaceCrabPot(w: World, x: number, y: number): RejectReason | null {
  if (!isTileOnMap(w.ctx.map, x, y)) return 'outOfBounds';
  if (objectAt(w, x, y)) return 'occupied';
  const water = (tx: number, ty: number) => isWaterTileWith(w.prop, tx, ty);
  const between = (water(x + 1, y) && water(x - 1, y)) || (water(x, y + 1) && water(x, y - 1));
  if (!between || !water(x, y)) return 'needsWater';
  return w.prop('Buildings', x, y, 'Passable') !== undefined ? 'mapObstacle' : null;
}

/**
 * Floor path items: Object.canBePlacedHere drops CollisionMask.Buildings (so flooring may go under buildings that
 * AllowsFlooringUnderneath), then placementAction refuses any terrain feature (flooring, HoeDirt, grass, trees).
 */
function canPlaceFlooring(w: World, x: number, y: number): RejectReason | null {
  return canItemBePlacedHere(w, x, y, true, Mask.All & ~Mask.Buildings) ?? (terrainAt(w, x, y) ? 'occupied' : null);
}

/**
 * Tilled soil: GameLocation.makeHoeDirt — Back "Diggable" (building tile properties included) and
 * !IsTileBlockedBy(tile, ~(Characters | Farmers)) with no passables ignored: anything on the tile blocks, even
 * flooring, a torch or a rug; terrainFeatures.TryAdd fails on any terrain feature.
 */
function canPlaceHoeDirt(w: World, x: number, y: number): RejectReason | null {
  if (!isTileOnMap(w.ctx.map, x, y)) return 'outOfBounds';
  if (w.prop('Back', x, y, 'Diggable') === undefined) return 'notDiggable';
  return tileBlockedBy(w, x, y, Mask.All, 0);
}

/**
 * Seeds (category -74, not saplings): HoeDirt with no crop on the tile, CanItemBePlacedHere(tile, itemIsPassable: true)
 * (trellis seeds too: the literal true is passed), then HoeDirt.canPlantThisSeedHere / plant (season not checked here).
 */
function canPlaceCrop(w: World, x: number, y: number): RejectReason | null {
  if (!isTileOnMap(w.ctx.map, x, y)) return 'outOfBounds';
  const t = terrainAt(w, x, y);
  if (t?.tf !== 'hoedirt') return 'needsHoeDirt';
  if (t.crop) return 'occupied';
  return canItemBePlacedHere(w, x, y, true);
}

/**
 * Object.placementAction, sapling terrain rule for fruit trees and tea: on a Farm the tile must be Diggable or
 * Type Grass/Dirt or CanPlantTrees T, and not NoSpawn Tree unless CanPlantTrees T — or else Diggable or Type Stone
 * (CanPlantTreesHere is true on a Farm). Diggable alone always suffices.
 */
function saplingTerrainOk(w: World, x: number, y: number): boolean {
  const diggable = w.prop('Back', x, y, 'Diggable') !== undefined;
  const type = w.prop('Back', x, y, 'Type');
  const canPlantTrees = eitherPropEquals(w.ctx.map, 'Back', x, y, 'CanPlantTrees', 'T');
  const farm = (diggable || type === 'Grass' || type === 'Dirt' || canPlantTrees) && (!noSpawnAt(w, x, y, 'Tree') || canPlantTrees);
  return farm || diggable || type === 'Stone';
}

/** Sapling branch head: `hoeDirt?.crop != null || (hoeDirt == null && terrainFeatures has the tile)`, then objects and HoeDirt. */
function saplingTileFailure(w: World, x: number, y: number): RejectReason | null {
  if (!isTileOnMap(w.ctx.map, x, y)) return 'outOfBounds';
  // Fruit-tree and tea saplings both return false on HoeDirt (canBePlacedHere: `if (hoeDirt == null) {...} return false`
  // and `objectAtTile != null || hoeDirtAtTile2 != null`), and on any other terrain feature or object.
  return terrainAt(w, x, y) || objectAt(w, x, y) ? 'occupied' : null;
}

/** FruitTree.IsTooCloseToAnotherTree(tile, fruitTreesOnly: false): the tree tiles within the 5x5 around the tile. */
function treesTooClose(w: World, x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = x - 2; i <= x + 2; i++) {
    for (let j = y - 2; j <= y + 2; j++) {
      const tf = terrainAt(w, i, j)?.tf;
      if (tf === 'tree' || tf === 'fruitTree') out.push([i, j]);
    }
  }
  return out;
}

/**
 * FruitTree.IsGrowthBlocked: the surrounding tiles holding any object, a terrain feature other than HoeDirt without a
 * crop or Grass (permanent map bushes count), a building footprint, flooring or any furniture.
 * (Artifact spots / seed spots are excepted by the game; a plan has none.)
 */
export function growthBlockers(w: World, x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [i, j] of [[x - 1, y - 1], [x, y - 1], [x + 1, y - 1], [x - 1, y], [x + 1, y], [x - 1, y + 1], [x, y + 1], [x + 1, y + 1]] as [number, number][]) {
    let blocked = tileOccupiedBy(w, i, j, Mask.Objects) !== null;
    if (!blocked && tileOccupiedBy(w, i, j, Mask.TerrainFeatures) !== null) {
      const t = terrainAt(w, i, j);
      blocked = !t || (t.tf === 'hoedirt' ? t.crop : t.tf !== 'grass');
    }
    blocked ||= tileOccupiedBy(w, i, j, Mask.Buildings | Mask.Flooring | Mask.Furniture) !== null;
    if (blocked) out.push([i, j]);
  }
  return out;
}

/** Fruit tree saplings: canBePlacedHere (tile, too close, growth blocked, CanItemBePlacedHere) + placementAction terrain rule. */
function canPlaceFruitTree(w: World, x: number, y: number, f: Failures): void {
  f.add(x, y, saplingTileFailure(w, x, y));
  for (const [i, j] of treesTooClose(w, x, y)) f.add(i, j, 'tooCloseToTree');
  for (const [i, j] of growthBlockers(w, x, y)) f.add(i, j, 'growthBlocked');
  f.add(x, y, canItemBePlacedHere(w, x, y, true) ?? (saplingTerrainOk(w, x, y) ? null : 'cannotPlantHere'));
}

/** Tea sapling: no tree-distance or growth rule; otherwise as a fruit tree (Object.canBePlacedHere IsTeaSapling branch). */
function canPlaceTeaBush(w: World, x: number, y: number): RejectReason | null {
  return saplingTileFailure(w, x, y) ?? canItemBePlacedHere(w, x, y, true) ?? (saplingTerrainOk(w, x, y) ? null : 'cannotPlantHere');
}

/**
 * Wild tree seeds: CanItemBePlacedHere(tile, itemIsPassable: true) and canPlaceWildTreeSeed — no tree-distance rule.
 * A HoeDirt without crop is allowed (placementAction replaces it with the Tree).
 */
function canPlaceWildTree(w: World, x: number, y: number): RejectReason | null {
  const r = canItemBePlacedHere(w, x, y, true);
  if (r) return r;
  // IsNoSpawnTile(tile, "Tree", ignoreTileSheetProperties: true), then the merged NoSpawn overridable by CanPlantTrees T.
  const strict = noSpawnAt(w, x, y, 'Tree', true);
  if (strict) return strict === 'building' ? 'occupied' : 'cannotPlantHere';
  if (noSpawnAt(w, x, y, 'Tree') && !eitherPropEquals(w.ctx.map, 'Back', x, y, 'CanPlantTrees', 'T')) return 'cannotPlantHere';
  if (objectAt(w, x, y)) return 'occupied';
  const t = terrainAt(w, x, y);
  return t && t.tf !== 'hoedirt' ? 'occupied' : null;
}

/**
 * Outdoor furniture: Furniture.canBePlacedHere (every catalog furniture is ground furniture allowed outdoors, never a
 * bed), then GetAdditionalFurniturePlacementStatus. Each footprint tile is checked; the first failure per tile is kept.
 *
 * Model limit: the game lets 1x1 furniture be dropped onto a table (furniture type 11) that holds nothing, becoming
 * its heldObject. A plan cannot express held items, so a table blocks like any other non-rug furniture.
 */
function canPlaceFurniture(w: World, item: CatalogItem, x: number, y: number, f: Failures): void {
  const map = w.ctx.map;
  const isRug = item.meta?.furnitureType === 'rug';
  const ignore = Mask.Buildings | Mask.Flooring | Mask.TerrainFeatures;
  for (let dy = 0; dy < item.footprint.h; dy++) {
    for (let dx = 0; dx < item.footprint.w; dx++) {
      const tx = x + dx, ty = y + dy;
      f.add(tx, ty, (() => {
        if (!isTileOnMap(map, tx, ty)) return 'outOfBounds';
        const placeable = tilePlaceableFailure(map, w.prop, tx, ty, item.passable);
        if (placeable) return placeable;
        const occ = occupantsAt(w, tx, ty);
        // Other furniture blocks unless it is a rug and this is not (AllowPlacementOnThisTile is false for all but beds).
        if (occ.some((o) => o.as === 'furniture' && (o.item.meta?.furnitureType !== 'rug' || isRug))) return 'occupied';
        if (occ.some((o) => o.as === 'object' && (!o.passable || !item.passable))) return 'occupied';
        const blocked = tileBlockedBy(w, tx, ty, Mask.All & ~(Mask.Furniture | Mask.Objects), ignore);
        if (blocked) return blocked;
        if (terrainAt(w, tx, ty)?.crop) return 'occupied';
        // GetAdditionalFurniturePlacementStatus: any NoFurniture value → 2; any map Buildings-layer tile → -1.
        if (w.prop('Back', tx, ty, 'NoFurniture') !== undefined) return 'noFurnitureHere';
        if (map.hasBuildingsTile[ty * map.width + tx] === 1) return 'mapObstacle';
        return null;
      })());
    }
  }
}

export function canPlaceItem(w: World, item: CatalogItem, x: number, y: number): PlacementCheck {
  const f = new Failures();
  switch (item.kind) {
    case 'object':
      if (item.id === '(O)710') f.add(x, y, canPlaceCrabPot(w, x, y));
      else if (item.meta?.requires === 'tree') f.add(x, y, canPlaceTapper(w, x, y));
      else if (item.meta?.terrainFeature === 'grass') f.add(x, y, canPlaceGrass(w, x, y));
      else f.add(x, y, canPlaceObject(w, item, x, y));
      break;
    // Fences: default branch (not a floor path item), CanItemBePlacedHere(tile, isPassable() = false).
    case 'fence': f.add(x, y, canPlaceObject(w, item, x, y)); break;
    case 'flooring': f.add(x, y, canPlaceFlooring(w, x, y)); break;
    case 'hoedirt': f.add(x, y, canPlaceHoeDirt(w, x, y)); break;
    case 'crop': f.add(x, y, canPlaceCrop(w, x, y)); break;
    case 'fruitTree': canPlaceFruitTree(w, x, y, f); break;
    case 'bush': f.add(x, y, canPlaceTeaBush(w, x, y)); break;
    case 'wildTree': f.add(x, y, canPlaceWildTree(w, x, y)); break;
    case 'furniture': canPlaceFurniture(w, item, x, y, f); break;
    case 'building': throw new Error('buildings are checked by canPlaceBuilding');
  }
  return f.result();
}
