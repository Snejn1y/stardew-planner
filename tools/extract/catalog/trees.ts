import type { CatalogItem, Season, SpriteRef } from '../../../src/stardew/data/types';
import { spriteRef } from '../textures';
import { readData } from './data';
import { seasonalSprites, SEASONS, toSeason } from './seasons';
import { parseText } from './strings';

interface FruitTreeData {
  DisplayName: string;
  Seasons: string[];
  Texture: string;
  TextureSpriteRow: number;
}

interface WildTreeData {
  Textures: { Condition: string | null; Season: string | null; Texture: string }[];
  SeedItemId: string | null;
  SeedPlantable: boolean;
  IsStumpDuringWinter: boolean;
  TapItems: unknown[] | null;
}

/**
 * Wild trees have no display name in the game data or strings; these are their English community names.
 * Unknown (modded) keys fall back to "Tree <key>".
 */
const WILD_TREE_NAMES: Record<string, string> = {
  1: 'Oak Tree', 2: 'Maple Tree', 3: 'Pine Tree', 7: 'Mushroom Tree', 8: 'Mahogany Tree',
  10: 'Mossy Tree', // Mossy Seed: random among 10/11/12
  13: 'Mystic Tree',
};

/** FruitTree.draw at growthStage 4 (mature), cosmetic season = the farm's season. Fruit and shadow omitted. */
function fruitTreeSprite(d: FruitTreeData, season: Season): SpriteRef {
  const rowY = d.TextureSpriteRow * 5 * 16;
  // Trunk: (384, row*80+48, 48, 32) at tile + (32, 64), origin (24, 32).
  const trunk = spriteRef(d.Texture, 384, rowY + 48, 48, 32, -16, -16);
  // Crown: ((12 + season*3)*16, row*80, 48, 64) at tile + (32, 64), origin (24, 80); drawn above the trunk.
  const crown = spriteRef(d.Texture, (12 + SEASONS.indexOf(season) * 3) * 16, rowY, 48, 64, -16, -64);
  return { ...trunk, overlays: [crown] };
}

/** Tree.ChooseTexture outdoors: first entry whose Season is unset or matches (no vanilla entry has a Condition). */
function wildTreeTexture(d: WildTreeData, season: Season): string {
  const match = d.Textures.find((t) => {
    if (t.Condition != null) throw new Error(`unsupported wild tree texture condition ${t.Condition}`);
    return t.Season == null || toSeason(t.Season) === season;
  });
  return (match ?? d.Textures[0]).Texture;
}

/** Tree.draw at growthStage 5 (mature, unshaken, no seed, no moss). Shadow omitted. */
function wildTreeSprite(d: WildTreeData, season: Season): SpriteRef {
  const texture = wildTreeTexture(d, season);
  // Stump: Tree.stumpSourceRect (32, 96, 16, 32) at (x*64, y*64 - 64).
  const stump = spriteRef(texture, 32, 96, 16, 32, 0, -16);
  // Tree.dayUpdate: IsStumpDuringWinter trees are stumps all winter (only the stump is drawn).
  if (season === 'winter' && d.IsStumpDuringWinter) return stump;
  // Crown: Tree.treeTopSourceRect (0, 0, 48, 96) at tile + (32, 64), origin (24, 96); drawn above the stump.
  return { ...stump, overlays: [spriteRef(texture, 0, 0, 48, 96, -16, -80)] };
}

export function buildFruitTrees(): CatalogItem[] {
  return Object.entries(readData<Record<string, FruitTreeData>>('FruitTrees')).map(([saplingId, d]) => ({
    id: `fruitTree:${saplingId}`,
    name: parseText(d.DisplayName),
    category: 'Fruit Trees',
    kind: 'fruitTree',
    layer: 'main',
    footprint: { w: 1, h: 1 }, // FruitTree.getBoundingBox
    passable: false, // FruitTree.isPassable: only once felled (health <= -99)
    ...seasonalSprites((season) => fruitTreeSprite(d, season)),
    meta: { saplingItemId: `(O)${saplingId}`, seasons: d.Seasons.map(toSeason).join(',') },
  }));
}

/**
 * One entry per plantable wild tree seed (Tree.GetWildTreeSeedLookup); trees no player action creates (palms) are
 * left out. When one seed maps to several types (Mossy Seed → 10/11/12, ResolveTreeTypeFromSeed picks at random),
 * the entry is keyed and drawn by the first type in data order and lists all types in meta.randomVariants.
 */
export function buildWildTrees(): CatalogItem[] {
  const typesPerSeed = new Map<string, [string, WildTreeData][]>();
  for (const [key, d] of Object.entries(readData<Record<string, WildTreeData>>('WildTrees'))) {
    if (!d.SeedPlantable || !d.SeedItemId) continue;
    const list = typesPerSeed.get(d.SeedItemId) ?? [];
    list.push([key, d]);
    typesPerSeed.set(d.SeedItemId, list);
  }
  return [...typesPerSeed].map(([seedItemId, types]) => {
    const [key, d] = types[0];
    const meta: Record<string, string | number | boolean> = { seedItemId };
    if (types.length > 1) meta.randomVariants = types.map(([k]) => k).join(',');
    // WildTreeData.CanBeTapped (TapItems non-empty); tappers need it. With random variants (Mossy 10/11/12, only 12
    // tappable) the planted type is unknown, so it is set when any variant is tappable: forbid only what the game must.
    if (types.some(([, t]) => (t.TapItems?.length ?? 0) > 0)) meta.canBeTapped = true;
    return {
      id: `tree:${key}`,
      name: WILD_TREE_NAMES[key] ?? `Tree ${key}`,
      category: 'Trees',
      kind: 'wildTree',
      layer: 'main',
      footprint: { w: 1, h: 1 }, // Tree.getBoundingBox
      passable: false, // Tree.isPassable: only at growthStage 0 or once felled
      ...seasonalSprites((season) => wildTreeSprite(d, season)),
      meta,
    };
  });
}

/** Tea Sapling (Object.IsTeaSapling) plants new Bush(tile, 3). */
export function buildTeaBush(): CatalogItem {
  const objects = readData<Record<string, { DisplayName: string }>>('Objects');
  return {
    id: 'bush:tea',
    name: parseText(objects['251'].DisplayName), // the bush has no name of its own
    category: 'Bushes',
    kind: 'bush',
    layer: 'main',
    footprint: { w: 1, h: 1 },
    passable: false, // Bush.isPassable: Junimos only
    // Bush.setUpSourceRect size 3, mature (age >= 20 => column 2), not in bloom (tileSheetOffset 0);
    // drawn at tile + (32, 64), origin (8, 32).
    ...seasonalSprites((season) => {
      const s = SEASONS.indexOf(season);
      return spriteRef('TileSheets\\bushes', (s % 2 ? 64 : 0) + 2 * 16, s < 2 ? 256 : 288, 16, 32, 0, -16);
    }),
    meta: { saplingItemId: '(O)251' },
  };
}
