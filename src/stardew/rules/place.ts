/**
 * canPlace: would the game accept this placement on the planned farm? Buildings follow
 * GameLocation.buildStructure / isBuildable (.cache/decomp/sv/StardewValley/GameLocation.cs ~L16662-17159).
 * Farmers, animals and NPCs never exist in a plan, so their checks are skipped.
 */
import type { CatalogItem } from '../data/types';
import { Failures, type PlacementCheck, type RejectReason } from './check';
import { canPlaceItem } from './items';
import {
  buildablePropsAllow, inBuildableRect, isPermanentBushAt, isTileOnMap, isTilePassable, tilePlaceableFailure,
} from './tiles';
import { confirmBuildingAccessibility } from './access';
import {
  buildingBlocksTile, catalogItem, getBuildingAt, isMovableOnly, makeWorld, occupantsAt, occupiesTile, terrainAt, type RuleContext, type World,
} from './world';

export type { RuleContext } from './world';
export type { PlacementCheck, RejectReason } from './check';

/**
 * GameLocation.isBuildable(tile, onlyNeedsToBePassable: false) ~L17123. Returns why it fails, or null.
 * Off-map tiles are reported as outOfBounds even when a buildable rect would reject them first.
 */
function buildableFailure(w: World, x: number, y: number): RejectReason | null {
  const map = w.ctx.map;
  if (!isTileOnMap(map, x, y)) return 'outOfBounds';
  if (!inBuildableRect(map, x, y)) return 'notBuildable';
  const b = getBuildingAt(w, x, y);
  if (b && b.p.uid !== w.ignoreUid) return 'occupied';
  // CanItemBePlacedHere(tile, itemIsPassable: false, All, ~Objects): passables other than objects are ignored.
  const placeable = tilePlaceableFailure(map, w.prop, x, y, false);
  if (placeable) return placeable;
  if (terrainAt(w, x, y)?.crop) return 'occupied'; // GetHoeDirtAtTile(tile)?.crop != null
  const occ = occupantsAt(w, x, y);
  // IsTileBlockedBy → IsTileOccupiedBy: any object; non-passable furniture / terrain features / buildings.
  // (The "(O)590" artifact-spot exception cannot arise: a plan holds no artifact spots.)
  if (occ.some((o) => o.as === 'object' || !o.passable)) return 'occupied';
  if (isPermanentBushAt(map, x, y)) return 'mapObstacle';
  if (buildingBlocksTile(w, x, y)) return 'occupied';
  if (!isTilePassable(map, x, y)) return 'mapObstacle';
  return buildablePropsAllow(w.prop, x, y) ? null : 'notBuildable';
}

/**
 * GameLocation.isBuildable(tile, onlyNeedsToBePassable: true): map passable and
 * !IsTileOccupiedBy(tile, All, All) — only non-passable occupants block. The game does no on-map check here
 * (off-map tiles are null, hence passable), so neither does this.
 */
function passableFailure(w: World, x: number, y: number): RejectReason | null {
  const map = w.ctx.map;
  if (!inBuildableRect(map, x, y)) return 'notBuildable';
  if (!isTilePassable(map, x, y)) return 'mapObstacle';
  if (occupantsAt(w, x, y).some((o) => !o.passable)) return 'occupied';
  if (isPermanentBushAt(map, x, y)) return 'mapObstacle';
  if (buildingBlocksTile(w, x, y)) return 'occupied';
  return null;
}

/** GameLocation.isPath ~L17110: a passable terrain feature, with no object or a passable one. */
function isPath(w: World, x: number, y: number): boolean {
  if (!terrainAt(w, x, y)?.passable) return false;
  const obj = occupantsAt(w, x, y).find((o) => o.as === 'object');
  return !obj || obj.passable;
}

/**
 * GameLocation.buildStructure. Without ignoreUid: new construction (the (typeId, data, …) overload — the human
 * door tile only needs to be passable). With ignoreUid: moving that building (the (Building, …) overload used by
 * CarpenterMenu's move — the building is isMoving, tiles under its current footprint are skipped, and the door
 * tile needs full isBuildable or a path). Buildings may go over flooring, tilled soil and grass: those are
 * passable, and buildStructure then removes terrain features under the footprint (flooring stays when
 * AllowsFlooringUnderneath).
 *
 * A movableOnly building (Farmhouse, Greenhouse) is refused with moveOnly unless ignoreUid is that same item.
 *
 * Moving the Farmhouse also runs CarpenterMenu.ConfirmBuildingAccessibility first (see access.ts); when it
 * fails the reason is noPathToExit and the tile below the door is reported.
 */
function canPlaceBuilding(ctx: RuleContext, item: CatalogItem, x: number, y: number, ignoreUid?: string): PlacementCheck {
  const w = makeWorld(ctx, ignoreUid);
  const moving = ignoreUid === undefined ? undefined : w.buildings.find((b) => b.p.uid === ignoreUid);
  const isMove = !!moving;
  const self = (tx: number, ty: number) => !!moving && occupiesTile(moving, tx, ty);

  const failures = new Failures();
  const fail = (tx: number, ty: number, reason: RejectReason | null) => failures.add(tx, ty, reason);

  // Farmhouse / Greenhouse: never in a construction menu; only the placement itself may be moved.
  if (isMovableOnly(item) && moving?.p.itemId !== item.id) {
    for (let dy = 0; dy < item.footprint.h; dy++) for (let dx = 0; dx < item.footprint.w; dx++) fail(x + dx, y + dy, 'moveOnly');
    return failures.result();
  }

  for (let dy = 0; dy < item.footprint.h; dy++) {
    for (let dx = 0; dx < item.footprint.w; dx++) {
      if (!self(x + dx, y + dy)) fail(x + dx, y + dy, buildableFailure(w, x + dx, y + dy));
    }
  }
  for (const a of item.placementTiles ?? []) {
    for (let dy = 0; dy < a.h; dy++) {
      for (let dx = 0; dx < a.w; dx++) {
        const tx = x + a.x + dx, ty = y + a.y + dy;
        if (!self(tx, ty)) fail(tx, ty, a.onlyPassable ? passableFailure(w, tx, ty) : buildableFailure(w, tx, ty));
      }
    }
  }
  const door = item.doors?.human;
  if (door) {
    const tx = x + door[0], ty = y + door[1] + 1;
    if (!self(tx, ty) && !isPath(w, tx, ty)) fail(tx, ty, isMove ? buildableFailure(w, tx, ty) : passableFailure(w, tx, ty));
  }

  if (isMove && item.id === '(BLD)Farmhouse' && !confirmBuildingAccessibility(w, item, x, y)) {
    const [dx, dy] = item.doors?.human ?? [-1, -1];
    fail(x + dx, y + dy + 1, 'noPathToExit');
  }

  return failures.result();
}

export function canPlace(ctx: RuleContext, itemId: string, x: number, y: number, opts?: { ignoreUid?: string }): PlacementCheck {
  const item = catalogItem(ctx.catalog, itemId);
  if (!item) throw new Error(`Unknown item ${itemId}`);
  if (item.kind === 'building') return canPlaceBuilding(ctx, item, x, y, opts?.ignoreUid);
  return canPlaceItem(makeWorld(ctx, opts?.ignoreUid), item, x, y);
}
