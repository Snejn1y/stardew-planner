import type { Aoe, CatalogItem } from '../../../src/stardew/data/types';
import { textureSize, textureUrl } from '../textures';
import { readData } from './data';
import { flowerAoe, isMachine, isScarecrow, scarecrowRadius } from './objectRules';
import { parseText } from './strings';

interface BigCraftableData {
  Name: string;
  DisplayName: string;
  CanBePlacedOutdoors: boolean;
  IsLamp: boolean;
  Texture: string | null;
  SpriteIndex: number;
  ContextTags: string[] | null;
}

/**
 * Big craftables whose Object.placementAction refuses an outdoor farm tile:
 * Staircase only works in the mines / Lewis' basement, Mini-Fridge needs a FarmHouse (or AllowMiniFridges, which no
 * farm map sets), Ostrich Incubator must be in a Barn.
 */
const FAILS_ON_FARM = new Set(['(BC)71', '(BC)216', '(BC)254']);

/**
 * Working equipment that is not in Data/Machines (statues, the Mini-Obelisk, farm helpers): listed with the machines,
 * where players look for it, instead of under Decor.
 */
/**
 * Same craftable facing another way, as separate game items: Wood Chair (26 down, 27 sideways), Door (79 front,
 * 80 side) and Locked Door (81, 82). Other same-named craftables differ in look (Rarecrows, Barrels, Stone Owls…).
 */
const FACINGS: string[][] = [['(BC)26', '(BC)27'], ['(BC)79', '(BC)80'], ['(BC)81', '(BC)82']];

const EQUIPMENT = new Set([
  '(BC)StatueOfBlessings', '(BC)StatueOfTheDwarfKing', '(BC)238', '(BC)239', '(BC)165', '(BC)272', '(BC)104', '(BC)99',
  '(BC)208', '(BC)MiniForge', '(BC)247', '(BC)214', '(BC)209',
]);

/** Object.placementAction branches that create a Chest. */
const CHESTS = new Set(['(BC)130', '(BC)232', '(BC)248', '(BC)256', '(BC)275', '(BC)BigChest', '(BC)BigStoneChest']);

export function buildBigCraftables(): CatalogItem[] {
  const all = readData<Record<string, BigCraftableData>>('BigCraftables');
  const items: CatalogItem[] = [];
  for (const [key, d] of Object.entries(all)) {
    const qid = `(BC)${key}`;
    const tags = d.ContextTags ?? [];
    // Object.isPlaceable: big craftables are type "Crafting", category -9, edibility -300 => placeable unless tagged.
    if (tags.includes('not_placeable') && !tags.includes('placeable')) continue;
    if (FAILS_ON_FARM.has(qid)) continue;

    const texture = d.Texture ?? 'TileSheets\\Craftables';
    const tex = textureSize(texture);
    const idx = d.SpriteIndex;
    const meta: Record<string, string | number | boolean> = {};
    let aoe: Aoe | undefined;
    let category = 'Decor';
    if (isScarecrow(d.Name, tags)) {
      category = 'Scarecrows';
      aoe = { kind: 'radius', r: scarecrowRadius(d.Name, tags), metric: 'euclid', strict: true }; // Vector2.Distance(...) < radius
    } else if (isMachine(qid) || EQUIPMENT.has(qid)) {
      category = 'Machines';
      aoe = flowerAoe(qid);
    } else if (CHESTS.has(qid)) {
      category = 'Storage';
    } else if (tags.includes('torch_item') || d.IsLamp) {
      category = 'Lighting';
    }
    if (tags.includes('tapper_item')) meta.requires = 'tree'; // Object.placementAction IsTapper branch
    if (qid === '(BC)238') { meta.maxPerFarm = 2; meta.farmOnly = true; } // Mini-Obelisk: OnlyPlaceOnFarm / OnlyPlaceTwo
    if (!d.CanBePlacedOutdoors) {
      // Only GameLocation.dropObject (spawning) checks setOutdoors; player placement (Utility.tryToPlaceItem) does not.
      meta.canBePlacedOutdoors = false;
      meta.ambiguous = 'CanBePlacedOutdoors=false, but player placement ignores it';
    }

    const item: CatalogItem = {
      id: qid,
      name: parseText(d.DisplayName),
      category,
      kind: 'object',
      layer: 'main',
      footprint: { w: 1, h: 1 },
      passable: false, // Object.isPassable: big craftables never are (Torch.isPassable: !bigCraftable)
      sprite: {
        texture: textureUrl(texture),
        // Object.getSourceRectForBigCraftable; drawn at (x*64, y*64 - 64): one tile above the footprint.
        x: (idx % (tex.w / 16)) * 16,
        y: Math.floor((idx * 16) / tex.w) * 32,
        w: 16, h: 32, offsetX: 0, offsetY: -16,
      },
    };
    if (aoe) item.aoe = aoe;
    if (Object.keys(meta).length) item.meta = meta;
    items.push(item);
  }
  // Craftables the game sells as separate items, one per facing: offered as one item with rotations.
  for (const ids of FACINGS) {
    const found = ids.map((id) => items.find((i) => i.id === id));
    if (found.some((i) => !i)) continue;
    found.forEach((i, n) => { i!.rotations = ids; if (n > 0) i!.rotationOf = ids[0]; });
  }
  return items;
}
