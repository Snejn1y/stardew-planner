import type { CatalogItem } from '../../../src/stardew/data/types';
import { spriteRef, textureSize } from '../textures';
import { readData } from './data';
import { parseText } from './strings';

interface FenceData { Texture: string }

/** Fence.gateId: Object.placementAction creates new Fence(tile, id, isGate: id == "325"). */
const GATE_ID = '325';
/** Fence.fenceDrawGuide[0] (no neighbours) and the solo gate piece (Fence.sourceRectForSoloGate). */
const SOLO_FENCE_INDEX = 5;
const SOLO_GATE_INDEX = 17;

/** Data/Fences → Fence objects; the gate is a Data/Fences entry of its own. */
export function buildFences(): CatalogItem[] {
  const objects = readData<Record<string, { DisplayName: string }>>('Objects');
  return Object.entries(readData<Record<string, FenceData>>('Fences')).map(([key, d]) => {
    const gate = key === GATE_ID;
    const idx = gate ? SOLO_GATE_INDEX : SOLO_FENCE_INDEX;
    const texW = textureSize(d.Texture).w;
    const item: CatalogItem = {
      id: `fence:${key}`,
      name: parseText(objects[key].DisplayName),
      category: 'Fences',
      kind: 'fence',
      layer: 'main',
      footprint: { w: 1, h: 1 },
      // Fence.isPassable: gates only while open (gatePosition >= 88); a placed gate starts closed.
      passable: false,
      // Fence.draw: 16x32 piece (idx*16 % width, idx*16 / width * 32) at (x*64, y*64 - 64).
      sprite: spriteRef(d.Texture, (idx * 16) % texW, Math.floor((idx * 16) / texW) * 32, 16, 32, 0, -16),
      // Texture width: Fence.draw picks piece idx at (idx*16 % width, idx*16 / width * 32) by its neighbours (render/connect.ts).
      meta: { itemId: `(O)${key}`, textureWidth: texW },
    };
    if (gate) item.meta!.gate = true;
    return item;
  });
}
