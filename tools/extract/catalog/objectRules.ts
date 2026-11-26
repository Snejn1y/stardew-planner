/** Ports of StardewValley.Object predicates shared by big craftables and objects. */
import type { Aoe } from '../../../src/stardew/data/types';
import { readData } from './data';

/** Object.GetBaseRadiusForSprinkler. */
export function sprinklerRadius(qid: string): number {
  return ({ '(O)599': 0, '(O)621': 1, '(O)645': 2 } as Record<string, number>)[qid] ?? -1;
}

/** Object.GetSprinklerTiles relative to the sprinkler tile (radius 0: adjacent; else the full square incl. its own tile). */
export function sprinklerTiles(radius: number): [number, number][] {
  if (radius === 0) return [[-1, 0], [1, 0], [0, 1], [0, -1]];
  const tiles: [number, number][] = [];
  for (let x = -radius; x <= radius; x++) for (let y = -radius; y <= radius; y++) tiles.push([x, y]);
  return tiles;
}

/** Object.IsScarecrow. */
export function isScarecrow(name: string, tags: string[]): boolean {
  return tags.includes('crow_scare') || name.includes('arecrow');
}

/** Object.GetRadiusForScarecrow; Farm.addCrows tests Vector2.Distance(scarecrow, crop) < radius. */
export function scarecrowRadius(name: string, tags: string[]): number {
  for (const t of tags) {
    const m = /^crow_scare_radius_(-?\d+)$/i.exec(t);
    if (m) return Number(m[1]);
  }
  return name.startsWith('Deluxe') ? 17 : 9;
}

interface MachineData { [field: string]: unknown }

/** Qualified ids with a Data/Machines entry. */
export function isMachine(qid: string): boolean {
  return qid in readData<Record<string, MachineData>>('Machines');
}

/**
 * Machines whose output uses the NEARBY_FLOWER_ID token (bee house): MachineDataUtility.GetNearbyFlowerItemId calls
 * Utility.findCloseFlower(range 5), a BFS limited to |dx|+|dy| <= 5.
 */
export function flowerAoe(qid: string): Aoe | undefined {
  const m = readData<Record<string, MachineData>>('Machines')[qid];
  if (m && JSON.stringify(m).includes('NEARBY_FLOWER_ID')) return { kind: 'radius', r: 5, metric: 'manhattan', strict: false };
  return undefined;
}
