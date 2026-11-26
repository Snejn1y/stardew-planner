import type { CatalogItem } from '../../../src/stardew/data/types';
import { textureSize, textureUrl } from '../textures';
import { readData } from './data';
import { isMachine, sprinklerRadius, sprinklerTiles } from './objectRules';
import { parseText } from './strings';

interface ObjectData {
  Name: string;
  DisplayName: string;
  Type: string | null;
  Category: number;
  Edibility: number;
  Texture: string | null;
  SpriteIndex: number;
  ContextTags: string[] | null;
}

/**
 * Placeable (O) items for which Object.placementAction leaves no persistent object on the tile:
 * bombs and fireworks (temporary sprites), Tree Fertilizer and Vinegar (applied to a tree),
 * Cookout Kit (campfire destroyed overnight), Tent Kit (temporary Tent).
 */
const NOT_PERSISTENT = new Set([
  '(O)286', '(O)287', '(O)288', '(O)893', '(O)894', '(O)895',
  '(O)805', '(O)419', '(O)926', '(O)TentKit',
]);

/** Object.placementAction adds a persistent Grass terrain feature for these (new Grass(1, 4) / new Grass(7, 4)). */
const GRASS_STARTERS = new Set(['(O)297', '(O)BlueGrassStarter']);

/** Object.isPassable's explicit list (non-big-craftable branch). */
const PASSABLE = new Set(['(O)93', '(O)286', '(O)287', '(O)288', '(O)297', '(O)590', '(O)893', '(O)894', '(O)895', '(O)BlueGrassStarter', '(O)SeedSpot']);

/** Object.isPlaceable for an object item (no instance state). */
function isPlaceable(qid: string, d: ObjectData, tags: string[], isSapling: boolean, isWildTreeSeed: boolean): boolean {
  if (tags.includes('placeable')) return true;
  if (tags.includes('not_placeable')) return false;
  return d.Type != null
    && (d.Category === -8 || d.Category === -9 || d.Type === 'Crafting' || isSapling || qid === '(O)710' || d.Category === -74 || d.Category === -19)
    && (d.Edibility < 0 || isWildTreeSeed);
}

/** Object.isDebrisOrForage. */
function isDebrisOrForage(d: ObjectData, tags: string[], qid: string): boolean {
  if (d.Category === -999 && (d.Name === 'Stone' || d.Name === 'Twig' || d.Name.toLowerCase().includes('weeds'))) return true;
  return [-79, -81, -80, -75, -23].includes(d.Category) || tags.includes('forage_item') || qid === '(O)430';
}

export function buildObjects(): CatalogItem[] {
  const all = readData<Record<string, ObjectData>>('Objects');
  const floorItems = new Set(Object.values(readData<Record<string, { ItemId: string }>>('FloorsAndPaths')).map((f) => f.ItemId));
  const fenceItems = new Set(Object.keys(readData<Record<string, unknown>>('Fences')));
  // Tree.GetWildTreeSeedLookup (SeedPlantable seeds) and Game1.fruitTreeData keys, as unqualified (O) ids.
  const wildTreeSeeds = new Set(Object.values(readData<Record<string, { SeedItemId?: string; SeedPlantable?: boolean }>>('WildTrees'))
    .filter((t) => t.SeedPlantable && t.SeedItemId).map((t) => t.SeedItemId!.replace(/^\(O\)/, '')));
  const fruitTreeSaplings = new Set(Object.keys(readData<Record<string, unknown>>('FruitTrees')));
  const items: CatalogItem[] = [];
  for (const [key, d] of Object.entries(all)) {
    const qid = `(O)${key}`;
    const tags = d.ContextTags ?? [];
    const isWildTreeSeed = wildTreeSeeds.has(key);
    const isSapling = qid === '(O)251' || isWildTreeSeed || fruitTreeSaplings.has(key); // Object.isSapling
    if (!isPlaceable(qid, d, tags, isSapling, isWildTreeSeed)) continue;
    if (isDebrisOrForage(d, tags, qid)) continue;
    // Seeds, saplings, tree seeds, fertilizer, floors/paths and fences become crops/trees/bushes/hoedirt/flooring/fences (later tasks).
    if (d.Category === -74 || d.Category === -19 || floorItems.has(key) || fenceItems.has(key) || isSapling) continue;
    if (NOT_PERSISTENT.has(qid)) continue;

    const texture = d.Texture ?? 'Maps\\springobjects';
    const tex = textureSize(texture);
    const idx = d.SpriteIndex;
    const meta: Record<string, string | number | boolean> = {};
    const radius = sprinklerRadius(qid);
    const torch = tags.includes('torch_item'); // placed as a Torch, whose isPassable is !bigCraftable
    let category = 'Decor';
    if (GRASS_STARTERS.has(qid)) { category = 'Grass'; meta.terrainFeature = 'grass'; } // sprite: item icon
    else if (radius >= 0) category = 'Sprinklers';
    else if (isMachine(qid) || qid === '(O)710') category = 'Machines';
    else if (torch) category = 'Lighting';
    if (qid === '(O)710') meta.requires = 'water'; // CrabPot.IsValidCrabPotLocationTile
    if (qid === '(O)326') meta.ambiguous = 'placeable, but consumed when picked up (ItemGrabMenu)';
    if (d.Name === 'SupplyCrate') meta.ambiguous = 'breakable loot crate (Object.performToolAction), only spawned by the game';

    const item: CatalogItem = {
      id: qid,
      name: parseText(d.DisplayName),
      category,
      kind: 'object',
      layer: 'main',
      footprint: { w: 1, h: 1 },
      passable: torch || PASSABLE.has(qid),
      sprite: {
        texture: textureUrl(texture),
        // Game1.getSourceRectForStandardTileSheet(texture, index, 16, 16)
        x: (idx * 16) % tex.w,
        y: Math.floor((idx * 16) / tex.w) * 16,
        w: 16, h: 16, offsetX: 0, offsetY: 0,
      },
    };
    if (radius >= 0) item.aoe = { kind: 'tiles', tiles: sprinklerTiles(radius) };
    if (Object.keys(meta).length) item.meta = meta;
    items.push(item);
  }
  return items;
}
