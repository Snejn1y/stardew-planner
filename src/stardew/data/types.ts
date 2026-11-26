export type FarmTypeId = 'standard'|'riverland'|'forest'|'hilltop'|'wilderness'|'fourcorners'|'beach'|'meadowlands';
export type Season = 'spring'|'summer'|'fall'|'winter';
export interface Rect { x: number; y: number; w: number; h: number }
/** Tile property name → value, as written in the map (e.g. Buildable: 'True', Diggable: 'T'). */
export type TileProps = Record<string, string>;
export interface FarmMap {
  id: FarmTypeId;
  /** Size in tiles. */
  width: number; height: number;
  /** 1 if the Back layer has a tile (row-major, index = y*width+x). */
  hasBack: Uint8Array | number[];
  /** 1 if the Buildings layer has a tile. */
  hasBuildingsTile: Uint8Array | number[];
  /** Sparse, index = y*width+x; tileset props merged with per-tile (TileData) props, per-tile wins. */
  props: { Back: Record<number, TileProps>; Buildings: Record<number, TileProps> };
  /** Farm.GetBuildableRectangle() (map property ValidBuildRect); null = whole map. */
  buildableRect: Rect | null;
  /** Raw Data/Buildings keys at the game's tileX/tileY: Farmhouse, Greenhouse, Shipping Bin, Pet Bowl. */
  defaultBuildings: { typeId: string; x: number; y: number }[];
  /**
   * Bushes the game spawns from the Paths layer that Bush.isDestroyable() never lets the player remove.
   * x,y = the bush's tile; size = Bush.size (0 small, 1 medium, 2 large, 4 walnut). Not drawn in backgrounds.
   */
  permanentBushes: { x: number; y: number; size: number }[];
  /** URLs (relative to the app base) of baked PNGs. */
  backgrounds: Record<Season, { below: string; above: string }>;
}
