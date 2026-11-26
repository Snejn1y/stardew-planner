/** Placement results: why the game refuses a placement, and how per-tile failures are reported. */
export type RejectReason =
  | 'outOfBounds' | 'notBuildable' | 'water' | 'mapObstacle' | 'occupied' | 'notDiggable' | 'needsHoeDirt'
  | 'tooCloseToTree' | 'growthBlocked' | 'cannotPlantHere' | 'needsTree' | 'needsWater' | 'noSprinklersHere'
  | 'noFurnitureHere' | 'noPathToExit' | 'moveOnly';
export interface PlacementCheck { ok: boolean; reason?: RejectReason; badTiles: [number, number][] }

/** When tiles fail for different reasons, the reported reason is the first of these present (every reason is listed). */
export const PRIORITY = [
  'moveOnly', 'outOfBounds', 'water', 'needsWater', 'mapObstacle', 'noFurnitureHere', 'noSprinklersHere', 'notBuildable',
  'notDiggable', 'needsHoeDirt', 'needsTree', 'cannotPlantHere', 'tooCloseToTree', 'growthBlocked', 'occupied',
  'noPathToExit',
] as const satisfies readonly RejectReason[];
// Compile-time check that PRIORITY covers the whole union.
type Missing = Exclude<RejectReason, (typeof PRIORITY)[number]>;
const _covered: Missing extends never ? true : never = true;
void _covered;

/**
 * Collects failing tiles. A tile keeps the first reason recorded for it (callers check in the game's order);
 * the overall reason is the PRIORITY-first reason among all failing tiles; badTiles lists every failing tile.
 */
export class Failures {
  private bad = new Map<string, { t: [number, number]; reason: RejectReason }>();

  add(x: number, y: number, reason: RejectReason | null | undefined): void {
    const k = `${x},${y}`;
    if (reason && !this.bad.has(k)) this.bad.set(k, { t: [x, y], reason });
  }

  has(x: number, y: number): boolean {
    return this.bad.has(`${x},${y}`);
  }

  result(): PlacementCheck {
    if (this.bad.size === 0) return { ok: true, badTiles: [] };
    const entries = [...this.bad.values()];
    const reason = PRIORITY.find((r) => entries.some((e) => e.reason === r)) ?? entries[0].reason;
    return { ok: false, reason, badTiles: entries.map((e) => e.t) };
  }
}
