import type { CatalogItem } from '../../../src/stardew/data/types';
import { spriteRef } from '../textures';
import { readData } from './data';
import { seasonalSprites } from './seasons';
import { parseText } from './strings';

interface FloorPathData {
  ItemId: string;
  Texture: string;
  Corner: { X: number; Y: number };
  WinterTexture: string | null;
  WinterCorner: { X: number; Y: number };
  ConnectType: string;
  /** FloorPathData.CornerSize (default 4): size of the corner pieces Default/CornerDecorated floors draw. */
  CornerSize?: number;
}

/** Data/FloorsAndPaths → Flooring terrain features (Object.placementAction IsFloorPathItem branch). */
export function buildFlooring(): CatalogItem[] {
  const objects = readData<Record<string, { DisplayName: string }>>('Objects');
  return Object.entries(readData<Record<string, FloorPathData>>('FloorsAndPaths')).map(([key, d]) => ({
    id: `(FL)${key}`,
    name: parseText(objects[d.ItemId].DisplayName), // floors have no name of their own; the placing item's
    category: 'Flooring',
    kind: 'flooring',
    layer: 'ground',
    footprint: { w: 1, h: 1 },
    passable: true, // Flooring.isPassable
    // Flooring.draw for a tile with no neighbours: drawGuide[0] = 0 => the 16x16 at the texture corner
    // (Random connect type picks drawGuideList[whichView], random per tile; index 0 is shown).
    // GetTexture/GetTextureCorner: winter variant when WinterTexture is set (farm is not a greenhouse).
    ...seasonalSprites((season) => {
      const winter = season === 'winter' && d.WinterTexture != null;
      const corner = winter ? d.WinterCorner : d.Corner;
      return spriteRef(winter ? d.WinterTexture! : d.Texture, corner.X, corner.Y, 16, 16, 0, 0);
    }),
    // Neighbour-based piece selection (Flooring.draw) happens at render time: render/connect.ts.
    meta: { itemId: `(O)${d.ItemId}`, connectType: d.ConnectType, cornerSize: d.CornerSize ?? 4 },
  }));
}
