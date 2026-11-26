import type { CatalogItem } from '../../../src/stardew/data/types';
import { spriteRef, textureSize } from '../textures';
import { readData } from './data';
import { parseText } from './strings';

/** Furniture.getTypeNumberFromName. */
function typeNumber(typeName: string): number {
  if (typeName.toLowerCase().startsWith('bed')) return 15;
  const types: Record<string, number> = {
    chair: 0, bench: 1, couch: 2, armchair: 3, dresser: 4, 'long table': 5, painting: 6, lamp: 7, decor: 8,
    bookcase: 10, table: 11, rug: 12, window: 13, fireplace: 14, torch: 16, sconce: 17,
  };
  return types[typeName.toLowerCase()] ?? 9;
}

/** Furniture.getDefaultSourceRectForType: sprite size in tiles. */
const DEFAULT_SPRITE: Record<number, [number, number]> = {
  0: [1, 2], 1: [2, 2], 2: [3, 2], 3: [2, 2], 4: [2, 2], 5: [5, 3], 6: [2, 2], 7: [1, 3], 8: [1, 2],
  10: [2, 3], 11: [2, 3], 12: [3, 2], 13: [1, 2], 14: [2, 5], 16: [1, 2], 17: [1, 2],
};
/** Furniture.getDefaultBoundingBoxForType: bounding box in tiles. */
const DEFAULT_BOX: Record<number, [number, number]> = {
  0: [1, 1], 1: [2, 1], 2: [3, 1], 3: [2, 1], 4: [2, 1], 5: [5, 2], 6: [2, 2], 7: [1, 1], 8: [1, 1],
  10: [2, 1], 11: [2, 2], 12: [3, 2], 13: [1, 2], 14: [2, 1], 16: [1, 1], 17: [1, 2],
};

/** "w h" in tiles, or "-1" for the type default. */
function size(field: string, fallback: [number, number]): [number, number] {
  if (field === '-1') return fallback;
  const [w, h] = field.trim().split(/\s+/).map(Number);
  return [w, h];
}

/** Furniture.placementRestriction: 0 indoors only, 1 outdoors only, 2 both. */
function placementRestriction(fields: string[], internalName: string, type: number): number {
  const explicit = Number.parseInt(fields[6] ?? '', 10);
  if (Number.isInteger(explicit) && explicit >= 0) return explicit;
  if (internalName.includes('TV')) return 0;
  const isTable = type === 11 || type === 5; // Furniture.IsTable
  return isTable || type === 1 || type === 0 || type === 8 || type === 16 ? 2 : 0;
}

/**
 * Whether the furniture can be placed outdoors on any farm:
 * GameLocation.CanPlaceThisFurnitureHere (farm: not decoratable, outdoors; no farm map sets AllowBeds, so beds never)
 * and Furniture.GetAdditionalFurniturePlacementStatus (wall furniture and the Industrial Pipe need a DecoratableLocation wall).
 */
function allowedOnFarm(qid: string, type: number, restriction: number): boolean {
  if (type === 15) return false;
  if (restriction !== 1 && restriction !== 2) return false;
  return !(type === 6 || type === 17 || type === 13 || qid === '(F)1293');
}

interface Px { x: number; y: number; w: number; h: number }
/** One rotation: source rect (px), bounding box (tiles), mirrored. */
interface Rotation { rot: number; src: Px; bw: number; bh: number; flip: boolean }

/**
 * Furniture.rotate + updateRotation from the default rotation: 4 rotations step 0→1→2→3, 2 rotations step 0→2;
 * tables, rugs and (F)724/(F)727 draw rotation 2 as 1. Every rotation starts from the default bounding box (rotate
 * only ever reaches 1 or 3 from 0 or 2). Rotations that come out identical are dropped.
 */
function rotationsOf(qid: string, internalName: string, type: number, count: number, def: Px, box: [number, number]): Rotation[] {
  const steps = count === 4 ? [0, 1, 2, 3] : count === 2 ? [0, 2] : [0];
  const p = type === 2 || type === 3 ? { x: -1, y: 1 } : type === 5 ? { x: -1, y: 0 } : { x: 0, y: 0 };
  const isTable = type === 11 || type === 5;
  const flag = (isTable || type === 12 || qid === '(F)724' || qid === '(F)727') && !internalName.includes('End Table') && !internalName.includes('EndTable');
  const flag2 = box[0] !== box[1];
  const p2 = type === 12 ? { x: 1, y: -1 } : { x: 0, y: 0 };
  const out: Rotation[] = [];
  const seen = new Set<string>();
  for (const rot of steps) {
    let r = rot;
    let src = def, [bw, bh] = box, flip = false;
    if (r > 0) {
      if (flag && r === 2) r = 1;
      if (flag2 && (r === 1 || r === 3)) [bw, bh] = [box[1] + p.y, box[0] + p.x];
      if (flag2) {
        const side = { x: def.x + def.w, y: def.y, w: def.h - 16 + p.y * 16 + p2.x * 16, h: def.w + 16 + p.x * 16 + p2.y * 16 };
        if (r === 1) src = side;
        else if (r === 2) src = { x: def.x + def.w + def.h - 16 + p.y * 16 + p2.x * 16, y: def.y, w: def.w, h: def.h };
        else if (r === 3) { src = side; flip = true; }
      } else {
        flip = r === 3;
        const step = count === 2 ? (r === 2 ? 1 : 0) : r === 3 ? 1 : r;
        src = { ...def, x: def.x + step * def.w };
      }
    }
    const key = JSON.stringify([src, bw, bh, flip]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ rot, src, bw, bh, flip });
  }
  return out;
}

/** Data/Furniture entries the player can place outdoors on the farm (each rotation its own item, see rotations). */
export function buildFurniture(): CatalogItem[] {
  const items: CatalogItem[] = [];
  for (const [key, raw] of Object.entries(readData<Record<string, string>>('Furniture'))) {
    const f = raw.split('/');
    const qid = `(F)${key}`;
    const type = typeNumber(f[1]);
    const restriction = placementRestriction(f, f[0], type);
    if (!allowedOnFarm(qid, type, restriction)) continue;

    // FurnitureDataDefinition.GetData: texture field 9, sprite index field 8 (else the numeric id).
    const texture = f[9] || 'TileSheets\\furniture';
    // GetSpriteIndex: ArgUtility.GetInt(fields, 8, -1) if > -1, else the id if numeric.
    const field8 = f[8] ? Number.parseInt(f[8], 10) : -1;
    const spriteIndex = field8 > -1 ? field8 : /^-?\d+$/.test(key) ? Number(key) : -1;
    if (spriteIndex < 0) throw new Error(`${qid}: no sprite index`);
    const texW = textureSize(texture).w;
    const [sw, sh] = size(f[2], DEFAULT_SPRITE[type] ?? [1, 2]);
    // RecalculateBoundingBox: no field => 1x1; "-1" => type default.
    const [bw, bh] = f[3] == null ? [1, 1] : size(f[3], DEFAULT_BOX[type] ?? [1, 1]);
    const meta: Record<string, string | number | boolean> = { furnitureType: f[1], placement: restriction };
    if (f[1] === 'randomized_plant') meta.ambiguous = 'RandomizedPlantFurniture draws random parts; the default sprite is shown';
    const def = { x: (spriteIndex * 16) % texW, y: Math.floor((spriteIndex * 16) / texW) * 16, w: sw * 16, h: sh * 16 };
    const rots = rotationsOf(qid, f[0], type, Number.parseInt(f[4] ?? '1', 10) || 1, def, [bw, bh]);
    const ids = rots.map((r) => (r.rot === 0 ? qid : `${qid}@${r.rot}`));
    rots.forEach((r, i) => {
      const item: CatalogItem = {
        id: ids[i],
        name: parseText(f[7]),
        category: 'Furniture',
        kind: 'furniture',
        layer: 'main',
        footprint: { w: r.bw, h: r.bh }, // bounding box (getTilesWide/High) in this rotation
        passable: type === 12, // Furniture.isPassable: rugs
        // updateDrawPosition: bottom of the sprite aligns with the bounding box bottom.
        sprite: spriteRef(texture, r.src.x, r.src.y, r.src.w, r.src.h, 0, r.bh * 16 - r.src.h),
        meta,
      };
      if (r.flip) item.sprite.flipX = true;
      if (ids.length > 1) item.rotations = ids;
      if (i > 0) item.rotationOf = qid;
      items.push(item);
    });
  }
  return items;
}
