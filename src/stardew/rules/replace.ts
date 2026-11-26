/**
 * replacedBy: the placements the game removes when a placement succeeds, so the plan can apply the same effect.
 * Call it only for a placement canPlace accepts.
 *
 * Ported from (.cache/decomp/sv/…):
 * - Buildings, construction and move: GameLocation.buildStructure (both overloads, GameLocation.cs ~L16749-16757 and
 *   ~L16928-16936) removes terrainFeatures under the footprint, keeping Flooring when the building
 *   AllowsFlooringUnderneath. Objects, furniture and large terrain features are never removed (isBuildable already
 *   refused objects and impassable furniture; passable rugs stay).
 * - Buildings, move only: setting isMoving = false after CarpenterMenu's buildStructure (CarpenterMenu.cs ~L1038) runs
 *   Building.OnEndMove → GameLocation.OnBuildingMoved → Building.performActionOnBuildingPlacement (Building.cs
 *   ~L1113-1142): the footprint again, plus AdditionalPlacementTiles — fully when not OnlyNeedsToBePassable, else only
 *   an impassable terrain feature — always keeping Flooring under an AllowsFlooringUnderneath building.
 *   New construction only runs performActionOnConstruction, which removes nothing.
 * - Wild tree seeds: Object.placementAction (Object.cs ~L6254) does terrainFeatures.Remove(tile) before adding the
 *   Tree, replacing a HoeDirt (canPlaceWildTreeSeed allows only HoeDirt without a crop there).
 * Nothing else is replaced: flooring, grass and saplings refuse any terrain feature; objects refuse any object; the
 * fruit-tree "remove HoeDirt" step is unreachable (canBePlacedHere refuses HoeDirt); crops plant into the HoeDirt.
 * A HoeDirt and its crop are one terrain feature, so both are returned together.
 */
import { catalogItem, makeWorld, occupantsAt, type RuleContext, type World } from './world';

/** Uids of the terrain-feature placements on a tile, optionally keeping flooring. */
function terrainUids(w: World, x: number, y: number, keepFlooring: boolean, onlyImpassable = false): string[] {
  const t = occupantsAt(w, x, y).filter((o) => o.as === 'terrain');
  if (onlyImpassable && !t.some((o) => !o.passable)) return [];
  return t.filter((o) => !(keepFlooring && o.as === 'terrain' && o.tf === 'flooring')).map((o) => o.p.uid);
}

export function replacedBy(ctx: RuleContext, itemId: string, x: number, y: number, opts?: { ignoreUid?: string }): string[] {
  const item = catalogItem(ctx.catalog, itemId);
  if (!item) throw new Error(`Unknown item ${itemId}`);
  const w = makeWorld(ctx, opts?.ignoreUid);
  const out = new Set<string>();
  const add = (uids: string[]) => { for (const u of uids) out.add(u); };

  if (item.kind === 'building') {
    const keep = item.allowsFlooringUnderneath !== false;
    for (let dy = 0; dy < item.footprint.h; dy++) {
      for (let dx = 0; dx < item.footprint.w; dx++) add(terrainUids(w, x + dx, y + dy, keep));
    }
    const isMove = opts?.ignoreUid !== undefined && w.buildings.some((b) => b.p.uid === opts.ignoreUid);
    if (isMove) {
      for (const a of item.placementTiles ?? []) {
        for (let dy = 0; dy < a.h; dy++) {
          for (let dx = 0; dx < a.w; dx++) add(terrainUids(w, x + a.x + dx, y + a.y + dy, keep, a.onlyPassable));
        }
      }
    }
  } else if (item.kind === 'wildTree') {
    add(terrainUids(w, x, y, false));
  }
  return [...out];
}
