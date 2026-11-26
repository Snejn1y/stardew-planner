import type { CatalogItem, SpriteRef } from '../../../src/stardew/data/types';
import { spriteRef } from '../textures';
import { readData } from './data';
import { canPlantOnFarm, type PlantableRule } from './plantRules';
import { seasonalSprites, toSeason } from './seasons';
import { parseText } from './strings';

interface CropData {
  Seasons: string[];
  DaysInPhase: number[];
  HarvestItemId: string;
  Texture: string | null;
  SpriteIndex: number;
  IsRaised: boolean;
  IsPaddyCrop: boolean;
  TintColors: string[] | null;
  PlantableLocationRules: PlantableRule[] | null;
}

/** Crop.cropSpriteSheet / CropData.GetCustomTextureName default. */
const CROP_TEXTURE = 'TileSheets\\crops';
/** Crop.isWildSeedCrop: the vanilla forage seeds use sprite row 23. */
const WILD_SEED_ROW = 23;
/** Crop.getSourceRect: harvest item "771" (Fiber) shifts the row by season. */
const FIBER = '771';

/** XNA Color properties used by Data/Crops TintColors. */
const NAMED_COLORS: Record<string, string> = { red: '#FF0000' };

/** Utility.StringToColor → "#RRGGBB" (alpha dropped; every vanilla tint is opaque). */
function parseColor(raw: string): string {
  const s = raw.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) return s.slice(0, 7).toUpperCase();
  const rgb = s.split(/\s+/).map(Number);
  if ((rgb.length === 3 || rgb.length === 4) && rgb.every(Number.isInteger)) {
    return `#${rgb.slice(0, 3).map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }
  const named = NAMED_COLORS[s.toLowerCase()];
  if (!named) throw new Error(`unknown color ${raw}`);
  return named;
}

/** The single synthetic tilled-soil item (HoeDirt, dry, no neighbours). */
export function buildHoeDirt(): CatalogItem {
  return {
    id: 'hoedirt',
    name: 'Tilled Soil', // no game string names HoeDirt itself ("Open Tilled Soil: {0}" on the farm computer)
    category: 'Farming',
    kind: 'hoedirt',
    layer: 'ground',
    footprint: { w: 1, h: 1 },
    passable: true, // HoeDirt.isPassable (raised crops block via the crop item)
    // HoeDirt.DrawOptimized: drawGuide[0] = 0 => (0,0,16,16); farm uses hoeDirt, or hoeDirtSnow in winter.
    ...seasonalSprites((season) => spriteRef(season === 'winter' ? 'TerrainFeatures\\hoeDirtSnow' : 'TerrainFeatures\\hoeDirt', 0, 0, 16, 16, 0, 0)),
  };
}

/** Crop.getSourceRect for a crop in its last phase (not yet harvested), plus its tint layer. */
function grownSprite(d: CropData, row: number): SpriteRef {
  const texture = d.Texture ?? CROP_TEXTURE;
  // phaseDays = DaysInPhase + [99999]; the last phase index is DaysInPhase.length, drawn at column phase + 1.
  const phase = d.DaysInPhase.length;
  const half = row % 2 !== 0 ? 128 : 0;
  // Drawn at tile centre with origin (8, 24) => 16x32 rect starting one tile above the footprint.
  const sprite = spriteRef(texture, Math.min(240, (phase + 1) * 16 + half), Math.floor(row / 2) * 32, 16, 32, 0, -16);
  if (d.TintColors?.length) {
    // Crop(seedId, ...) picks a random TintColors entry; the first is used.
    // coloredSourceRect: column phase + 2 of the unshifted rowInSpriteSheet.
    const baseHalf = d.SpriteIndex % 2 !== 0 ? 128 : 0;
    const overlay = spriteRef(texture, (phase + 2) * 16 + baseHalf, Math.floor(d.SpriteIndex / 2) * 32, 16, 32, 0, -16);
    sprite.overlays = [{ ...overlay, tint: parseColor(d.TintColors[0]) }];
  }
  return sprite;
}

/**
 * Data/Crops seeds that can be planted in the farm's ground. Mixed Seeds / Mixed Flower Seeds are not Data/Crops
 * keys (Crop.ResolveSeedId picks a random crop), so they are not items. Giant crops only grow by chance.
 */
export function buildCrops(): CatalogItem[] {
  const objects = readData<Record<string, { DisplayName: string }>>('Objects');
  const items: CatalogItem[] = [];
  for (const [seedId, d] of Object.entries(readData<Record<string, CropData>>('Crops'))) {
    if (!d.Seasons.length) continue; // HoeDirt.canPlantThisSeedHere
    if (!canPlantOnFarm(d.PlantableLocationRules)) continue; // HoeDirt.plant → CanPlantSeedsHere
    const harvestId = d.HarvestItemId.replace(/^\(O\)/, '');
    const wildSeed = d.SpriteIndex === WILD_SEED_ROW && (d.Texture ?? CROP_TEXTURE) === CROP_TEXTURE;
    const meta: Record<string, string | number | boolean> = {
      seedItemId: `(O)${seedId}`,
      seasons: d.Seasons.map(toSeason).join(','),
    };
    if (d.IsRaised) meta.trellis = true;
    if (d.IsPaddyCrop) meta.paddy = true;
    if (wildSeed) meta.wildSeed = true; // grows into a random forage item; phaseToShow is random too
    items.push({
      id: `crop:${seedId}`,
      // Wild seeds' harvest is random, so they keep the seed's name.
      name: parseText(objects[wildSeed ? seedId : harvestId].DisplayName),
      category: 'Crops',
      kind: 'crop',
      layer: 'main',
      footprint: { w: 1, h: 1 },
      passable: !d.IsRaised, // HoeDirt.isPassable: raised (trellis) crops block everyone but Junimos
      ...seasonalSprites((season) => {
        let row = d.SpriteIndex;
        if (harvestId === FIBER) row += season === 'fall' ? 1 : season === 'winter' ? 2 : 0;
        return grownSprite(d, row);
      }),
      meta,
    });
  }
  return items;
}
