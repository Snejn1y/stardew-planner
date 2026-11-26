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
  /** GameLocation.warps from the NPCWarp/Warp map properties (from tile; may lie just off the map). */
  warps: { x: number; y: number; target: string }[];
  /** URLs (relative to the app base) of baked PNGs. */
  /** Baked map layers: below = Back + Buildings, front = Front (sorted by row with placements), above = AlwaysFront. */
  backgrounds: Record<Season, { below: string; front: string; above: string }>;
  /** Rows that hold Front tiles. */
  frontRows: number[];
}

export type PlacementKind = 'building'|'object'|'flooring'|'fence'|'hoedirt'|'crop'|'fruitTree'|'wildTree'|'bush'|'furniture';
export type Layer = 'ground'|'main';             // ground: flooring, hoedirt; main: everything else (crops sit on hoedirt)
/** Texture URL relative to the app base; x,y,w,h = source rect in px; offsets (px) of the sprite's top-left from the footprint top-left. */
export interface SpriteRef {
  texture: string; x: number; y: number; w: number; h: number; offsetX: number; offsetY: number;
  /** Multiply color "#RRGGBB" (crop tint overlays); absent = untinted. */
  tint?: string;
  /** Further parts the game draws above this one, in draw order (tree crowns, crop colour layers). */
  overlays?: SpriteRef[];
  /** Parts the game draws behind this one, in draw order (a building's closed animal door, the pet bowl's base). */
  underlays?: SpriteRef[];
  /** Drawn mirrored horizontally within its own rect (SpriteEffects.FlipHorizontally; rotated furniture). */
  flipX?: boolean;
}
export type Aoe =
  | { kind: 'tiles'; tiles: [number, number][] }  // relative to footprint top-left (sprinklers)
  | { kind: 'radius'; r: number; metric: 'euclid' | 'manhattan'; strict: boolean }  // as the game measures it; strict: distance < r, else <= r
  | { kind: 'square'; minX: number; minY: number; maxX: number; maxY: number }; // relative (Junimo hut)
export interface CatalogItem {
  id: string;                    // qualified: "(BLD)Barn", "(BC)10", "(O)645", "(FL)...", "(F)...", "crop:<seedId>", "tree:<id>"
  name: string;                  // English display name from game strings
  category: string;              // palette group, e.g. "Buildings", "Sprinklers", "Machines", "Decor", "Crops"
  kind: PlacementKind;
  layer: Layer;
  footprint: { w: number; h: number };
  blocked?: [number, number][];  // building collision tiles relative to top-left, when not full footprint
  doors?: { human?: [number, number]; animal?: [number, number] };
  passable: boolean;
  /** Spring look (or the only look). */
  sprite: SpriteRef;
  /** Only the seasons the game draws differently from `sprite`. */
  seasonSprites?: Partial<Record<Season, SpriteRef>>;
  aoe?: Aoe;
  /** Buildings: Data/Buildings AdditionalPlacementTiles (TileArea relative to top-left) that must be clear (or only passable) when placing. */
  placementTiles?: { x: number; y: number; w: number; h: number; onlyPassable: boolean }[];
  /**
   * Buildings: Data/Buildings TileProperties grouped by layer + TileArea (relative to top-left), in data order (later wins).
   * A null value means the building reports the property with no value, which hides the map's own value.
   */
  tileProperties?: { layer: string; x: number; y: number; w: number; h: number; props: Record<string, string | null> }[];
  onePerFarm?: boolean;
  /** Buildings: Data/Buildings AllowsFlooringUnderneath; absent = true (the game default). */
  allowsFlooringUnderneath?: boolean;
  meta?: Record<string, string | number | boolean>; // kind-specific fields needed by rules
  /**
   * Rotatable furniture: the item ids of every rotation in Furniture.rotate() order, the default one first. Each
   * rotation is its own item (own footprint and sprite); the same list is on all of them.
   */
  rotations?: string[];
  /** A rotation other than the default: the id of the default item. Not listed in the catalog on its own. */
  rotationOf?: string;
}
export interface Catalog { items: CatalogItem[] }
