export type FarmTypeId = 'standard'|'riverland'|'forest'|'hilltop'|'wilderness'|'fourcorners'|'beach'|'meadowlands';
export type Season = 'spring'|'summer'|'fall'|'winter';
export interface Rect { x: number; y: number; w: number; h: number }
/** Tile property name → value, as written in the map (e.g. Buildable: 'True', Diggable: 'T'). */
export type TileProps = Record<string, string>;
/**
 * Property sources of one map tile, kept apart because the game sometimes reads only one of them
 * (e.g. IsNoSpawnTile(ignoreTileSheetProperties: true)). Read via src/stardew/data/tileProps.ts.
 */
export interface TilePropSources {
  /** Per-tile instance properties (xTile Tile.Properties; TMX TileData objects). */
  tile?: TileProps;
  /** Tileset properties of the tile index (xTile Tile.TileIndexProperties). */
  index?: TileProps;
}
export interface FarmMap {
  id: FarmTypeId;
  /** Size in tiles. */
  width: number; height: number;
  /** 1 if the Back layer has a tile (row-major, index = y*width+x). */
  hasBack: Uint8Array | number[];
  /** 1 if the Buildings layer has a tile. */
  hasBuildingsTile: Uint8Array | number[];
  /** Sparse, index = y*width+x; only tiles with any property. */
  props: { Back: Record<number, TilePropSources>; Buildings: Record<number, TilePropSources> };
  /** Farm.GetBuildableRectangle() (map property ValidBuildRect); null = whole map. */
  buildableRect: Rect | null;
  /** Raw Data/Buildings keys at the game's tileX/tileY: Farmhouse, Greenhouse, Shipping Bin, Pet Bowl (+ Coop on Meadowlands). */
  defaultBuildings: { typeId: string; x: number; y: number }[];
  /**
   * Bushes the game spawns from the Paths layer that Bush.isDestroyable() never lets the player remove.
   * x,y = the bush's tile; size = Bush.size (0 small, 1 medium, 2 large, 4 walnut). Not drawn in backgrounds.
   */
  permanentBushes: { x: number; y: number; size: number }[];
  /** URLs (relative to the app base) of baked PNGs. */
  backgrounds: Record<Season, { below: string; above: string }>;
}
