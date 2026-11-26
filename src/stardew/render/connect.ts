/**
 * Neighbour-connected sprites: fences, floors/paths and tilled soil pick their piece from what lies next to them.
 * Sources (.cache/decomp/sv): StardewValley/Fence.cs (getDrawSum, countsForDrawing, populateFenceDrawGuide, draw),
 * StardewValley.TerrainFeatures/Flooring.cs (gatherNeighbors, populateDrawGuide, draw),
 * StardewValley.TerrainFeatures/HoeDirt.cs (gatherNeighbors, populateDrawGuide, DrawOptimized).
 * Pure functions: the scene supplies the neighbours (render/scene.ts).
 */
import type { CatalogItem, SpriteRef } from '../data/types';

/** The same-layer connectable item at an offset from the tile: a fence (objects), a floor, or tilled soil; 'offMap' off the map. */
export type NeighbourAt = (dx: number, dy: number) => CatalogItem | 'offMap' | undefined;

/** Fence.populateFenceDrawGuide: draw sum → piece index. */
export const FENCE_DRAW_GUIDE: Readonly<Record<number, number>> = {
  0: 5, 10: 9, 100: 10, 1000: 3, 500: 5, 1010: 8, 1100: 6, 1500: 3, 600: 0, 510: 2, 110: 7, 1600: 0, 1610: 4, 1510: 2, 1110: 7, 610: 4,
};
/** Fence.sourceRectForSoloGate. */
const SOLO_GATE = 17;
/** Fence.fencePieceWidth / fencePieceHeight. */
const PIECE_W = 16, PIECE_H = 32;

/** Flooring.populateDrawGuide: (neighbourMask & 15) → piece index in the floor's 4x4 block. */
export const FLOOR_DRAW_GUIDE: Readonly<Record<number, number>> = {
  0: 0, 6: 1, 14: 2, 12: 3, 4: 16, 7: 17, 15: 18, 13: 19, 5: 32, 3: 33, 11: 34, 9: 35, 1: 48, 2: 49, 10: 50, 8: 51,
};
/**
 * Flooring.drawGuideList: the guide's values in the Dictionary's insertion order (Random floors pick one per tile).
 * Written out because JS objects iterate integer keys in numeric order.
 */
export const FLOOR_DRAW_GUIDE_LIST: readonly number[] = [0, 1, 2, 3, 16, 17, 18, 19, 32, 33, 34, 35, 48, 49, 50, 51];

/** HoeDirt.populateDrawGuide: neighbour mask → piece position in the 4x4 block. */
export const HOE_DIRT_DRAW_GUIDE: Readonly<Record<number, number>> = {
  0: 0, 8: 15, 2: 13, 1: 12, 4: 4, 9: 11, 3: 9, 5: 8, 6: 1, 12: 3, 10: 14, 7: 5, 15: 6, 13: 7, 11: 10, 14: 2,
};

const isGate = (i: CatalogItem) => i.meta?.gate === true;

/**
 * Fence.getDrawSum: right +100, left +10, below +500, above +1000 for each neighbouring fence that countsForDrawing
 * this one: not a gate, and the same fence type — or any type when this one is the gate.
 */
export function fenceDrawSum(self: CatalogItem, at: NeighbourAt): number {
  const counts = (n: ReturnType<NeighbourAt>) =>
    n !== undefined && n !== 'offMap' && n.kind === 'fence' && !isGate(n) && (n.id === self.id || isGate(self));
  return (counts(at(1, 0)) ? 100 : 0) + (counts(at(-1, 0)) ? 10 : 0) + (counts(at(0, 1)) ? 500 : 0) + (counts(at(0, -1)) ? 1000 : 0);
}

type Piece = Omit<SpriteRef, 'texture' | 'tint' | 'overlays'>;
/** Fence.draw for a closed gate (gatePosition 0) by draw sum; positions converted from screen px (x4) to tile px. */
const GATE_PIECES: Readonly<Record<number, Piece[]>> = {
  10: [{ x: 0, y: 192, w: 24, h: 48, offsetX: -4, offsetY: -32 }],
  100: [{ x: 0, y: 240, w: 24, h: 48, offsetX: -4, offsetY: -32 }],
  1000: [{ x: 0, y: 288, w: 24, h: 32, offsetX: 5, offsetY: -21 }],
  500: [{ x: 0, y: 320, w: 24, h: 32, offsetX: 5, offsetY: -21 }],
  110: [{ x: 0, y: 128, w: 24, h: 32, offsetX: -4, offsetY: -16 }],
  1500: [{ x: 0, y: 160, w: 16, h: 16, offsetX: 5, offsetY: -21 }, { x: 0, y: 176, w: 16, h: 16, offsetX: 5, offsetY: -5 }],
};

function fenceSprite(self: CatalogItem, base: SpriteRef, at: NeighbourAt): SpriteRef {
  const sum = fenceDrawSum(self, at);
  let idx = FENCE_DRAW_GUIDE[sum];
  if (isGate(self)) {
    const pieces = GATE_PIECES[sum];
    if (pieces) {
      const [first, ...rest] = pieces.map((p) => ({ texture: base.texture, ...p }));
      return rest.length ? { ...first, overlays: rest } : first;
    }
    idx = SOLO_GATE;
  }
  const texW = Number(self.meta?.textureWidth ?? 48);
  return { ...base, x: (idx * PIECE_W) % texW, y: Math.floor((idx * PIECE_W) / texW) * PIECE_H };
}

/** Flooring._offsets: offset → direction bit. */
const FLOOR_NEIGHBOURS: readonly [number, number, number][] = [
  [0, -1, 1], [0, 1, 4], [1, 0, 2], [-1, 0, 8], [1, -1, 16], [-1, -1, 32], [1, 1, 64], [-1, 1, 128],
];

/** Flooring.gatherNeighbors: a tile off the map counts as a neighbour; otherwise a floor of the same type. */
export function flooringMask(self: CatalogItem, at: NeighbourAt): number {
  let mask = 0;
  for (const [dx, dy, bit] of FLOOR_NEIGHBOURS) {
    const n = at(dx, dy);
    if (n === 'offMap' || (n !== undefined && n.kind === 'flooring' && n.id === self.id)) mask |= bit;
  }
  return mask;
}

/** FNV-1a of a string: a stable stand-in for the game's random Flooring.whichView (0-15). */
function viewOf(uid: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < uid.length; i++) { h ^= uid.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) % 16;
}

function flooringSprite(self: CatalogItem, base: SpriteRef, at: NeighbourAt, uid: string): SpriteRef {
  const type = String(self.meta?.connectType ?? 'Default');
  const mask = flooringMask(self, at);
  const n = type === 'Random' ? FLOOR_DRAW_GUIDE_LIST[viewOf(uid)] : FLOOR_DRAW_GUIDE[mask & 15];
  const cx = base.x, cy = base.y;
  const main: SpriteRef = { ...base, x: cx + ((n * 16) % 256), y: Math.floor(n / 16) * 16 + cy, w: 16, h: 16, offsetX: 0, offsetY: 0 };
  delete main.overlays;
  if (type !== 'Default' && type !== 'CornerDecorated') return main;
  // Corner pieces where two sides join but the diagonal between them is missing (drawn above the main piece).
  const cs = Number(self.meta?.cornerSize ?? 4);
  const corner = (x: number, y: number, offsetX: number, offsetY: number): SpriteRef =>
    ({ texture: base.texture, x, y, w: cs, h: cs, offsetX, offsetY });
  const overlays: SpriteRef[] = [];
  if ((mask & 9) === 9 && (mask & 32) === 0) overlays.push(corner(64 - cs + cx, 48 - cs + cy, 0, 0));
  if ((mask & 3) === 3 && (mask & 16) === 0) overlays.push(corner(16 + cx, 48 - cs + cy, 16 - cs, 0));
  if ((mask & 6) === 6 && (mask & 64) === 0) overlays.push(corner(16 + cx, cy, 16 - cs, type === 'Default' ? 12 : 16 - cs));
  if ((mask & 12) === 12 && (mask & 128) === 0) overlays.push(corner(64 - cs + cx, cy, 0, 16 - cs));
  return overlays.length ? { ...main, overlays } : main;
}

/** HoeDirt._offsets: N 1, S 4, E 2, W 8; any neighbouring tilled soil counts. */
function hoeDirtSprite(base: SpriteRef, at: NeighbourAt): SpriteRef {
  const has = (dx: number, dy: number) => { const n = at(dx, dy); return n !== undefined && n !== 'offMap' && n.kind === 'hoedirt'; };
  const mask = (has(0, -1) ? 1 : 0) | (has(1, 0) ? 2 : 0) | (has(0, 1) ? 4 : 0) | (has(-1, 0) ? 8 : 0);
  const pos = HOE_DIRT_DRAW_GUIDE[mask];
  return { ...base, x: base.x + (pos % 4) * 16, y: base.y + Math.floor(pos / 4) * 16 };
}

/** Whether an item's sprite depends on its neighbours. */
export function isConnected(item: CatalogItem): boolean {
  return item.kind === 'fence' || item.kind === 'flooring' || item.kind === 'hoedirt';
}

/**
 * The piece to draw for a connected item given its neighbours; `base` is its (season) sprite, which fixes the texture
 * and the texture corner. undefined for items that do not connect.
 */
export function connectedSprite(item: CatalogItem, base: SpriteRef, at: NeighbourAt, uid: string): SpriteRef | undefined {
  switch (item.kind) {
    case 'fence': return fenceSprite(item, base, at);
    case 'flooring': return flooringSprite(item, base, at, uid);
    case 'hoedirt': return hoeDirtSprite(base, at);
    default: return undefined;
  }
}
