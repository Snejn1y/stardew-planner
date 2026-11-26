import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { Catalog, CatalogItem, SpriteRef } from '../../src/stardew/data/types';
import { CONTENT_DIR } from '../../tools/extract/config';
import { CATALOG_PATH } from '../../tools/extract/catalog/core';

const contentPresent = existsSync(CONTENT_DIR);
const catalog: Catalog = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
const byId = new Map(catalog.items.map((i) => [i.id, i]));
const get = (id: string): CatalogItem => {
  const item = byId.get(id);
  if (!item) throw new Error(`missing ${id}`);
  return item;
};
const data = <T>(name: string): T => JSON.parse(readFileSync(join(CONTENT_DIR, 'Data', `${name}.json`), 'utf8'));
const tex = (p: string) => `game-data/stardew/textures/${p}.png`;
const rect = (s: SpriteRef | undefined) => s && { texture: s.texture, x: s.x, y: s.y, w: s.w, h: s.h, offsetX: s.offsetX, offsetY: s.offsetY };

describe('catalog (generated output, all kinds)', () => {
  it('item ids are unique across the whole catalog', () => {
    expect(byId.size).toBe(catalog.items.length);
  });

  it('every sprite, overlay and season texture exists', () => {
    for (const item of catalog.items) {
      const all: SpriteRef[] = [];
      const walk = (s: SpriteRef) => { all.push(s); s.overlays?.forEach(walk); };
      walk(item.sprite);
      Object.values(item.seasonSprites ?? {}).forEach(walk);
      for (const s of all) expect(existsSync(join('public', s.texture)), `${item.id} ${s.texture}`).toBe(true);
    }
  });

  it('still contains the core items', () => {
    expect(get('(BLD)Barn').kind).toBe('building');
    expect(get('(BC)130').kind).toBe('object');
  });
});

describe('flooring', () => {
  it.runIf(contentPresent)('every Data/FloorsAndPaths entry is present (kind flooring, layer ground)', () => {
    for (const key of Object.keys(data<Record<string, unknown>>('FloorsAndPaths'))) {
      expect(get(`(FL)${key}`), key).toMatchObject({ kind: 'flooring', layer: 'ground', passable: true, footprint: { w: 1, h: 1 } });
    }
  });

  it('Wood Floor: isolated tile at Corner, winter texture variant', () => {
    const wood = get('(FL)0');
    expect(wood.name).toBe('Wood Floor');
    expect(wood.sprite).toEqual({ texture: tex('TerrainFeatures/Flooring'), x: 0, y: 0, w: 16, h: 16, offsetX: 0, offsetY: 0 });
    expect(wood.seasonSprites).toEqual({ winter: { texture: tex('TerrainFeatures/Flooring_winter'), x: 0, y: 0, w: 16, h: 16, offsetX: 0, offsetY: 0 } });
    expect(get('(FL)9').sprite).toMatchObject({ x: 64, y: 128 }); // Stepping Stone Path corner
  });
});

describe('fences', () => {
  it.runIf(contentPresent)('every Data/Fences entry is present, gate included', () => {
    for (const key of Object.keys(data<Record<string, unknown>>('Fences'))) {
      expect(get(`fence:${key}`).kind, key).toBe('fence');
    }
  });

  it('Wood Fence: solo piece (fenceDrawGuide[0] = 5), drawn one tile up', () => {
    expect(get('fence:322')).toMatchObject({ name: 'Wood Fence', layer: 'main', passable: false, footprint: { w: 1, h: 1 } });
    expect(get('fence:322').sprite).toEqual({ texture: tex('LooseSprites/Fence1'), x: 32, y: 32, w: 16, h: 32, offsetX: 0, offsetY: -16 });
    expect(get('fence:298').sprite.texture).toBe(tex('LooseSprites/Fence5'));
  });

  it('Gate (325) is its own item: solo gate piece 17, closed = not passable', () => {
    const gate = get('fence:325');
    expect(gate).toMatchObject({ name: 'Gate', kind: 'fence', passable: false, meta: { gate: true } });
    expect(gate.sprite).toEqual({ texture: tex('LooseSprites/Fence1'), x: 32, y: 160, w: 16, h: 32, offsetX: 0, offsetY: -16 });
    expect(get('fence:322').meta?.gate).toBeUndefined();
  });
});

describe('hoe dirt', () => {
  it('single synthetic hoedirt item on the ground layer, snow texture in winter', () => {
    const dirt = get('hoedirt');
    expect(dirt).toMatchObject({ kind: 'hoedirt', layer: 'ground', passable: true, footprint: { w: 1, h: 1 } });
    expect(dirt.sprite).toEqual({ texture: tex('TerrainFeatures/hoeDirt'), x: 0, y: 0, w: 16, h: 16, offsetX: 0, offsetY: 0 });
    expect(dirt.seasonSprites?.winter?.texture).toBe(tex('TerrainFeatures/hoeDirtSnow'));
    expect(catalog.items.filter((i) => i.kind === 'hoedirt')).toHaveLength(1);
  });
});

describe('crops', () => {
  it.runIf(contentPresent)('one crop:<seedId> per Data/Crops seed that can grow on the farm', () => {
    const crops = data<Record<string, unknown>>('Crops');
    // Cactus Seeds: PlantableLocationRules deny outdoors outside Ginger Island.
    const farmable = Object.keys(crops).filter((k) => k !== '802');
    for (const key of farmable) expect(get(`crop:${key}`).kind, key).toBe('crop');
    expect(byId.has('crop:802')).toBe(false);
    expect(catalog.items.filter((i) => i.kind === 'crop')).toHaveLength(farmable.length);
  });

  it('random mixed seeds and giant crops are not items', () => {
    for (const id of ['crop:770', 'crop:MixedFlowerSeeds']) expect(byId.has(id), id).toBe(false);
    expect(catalog.items.some((i) => /giant/i.test(i.id))).toBe(false);
  });

  it('Parsnip: fully grown phase sprite, drawn one tile up, season recorded', () => {
    const parsnip = get('crop:472');
    expect(parsnip).toMatchObject({ name: 'Parsnip', kind: 'crop', layer: 'main', passable: true, footprint: { w: 1, h: 1 } });
    expect(parsnip.meta?.seasons).toBe('spring');
    // 4 DaysInPhase => last phase index 4, column 5; row 0.
    expect(parsnip.sprite).toEqual({ texture: tex('TileSheets/crops'), x: 80, y: 0, w: 16, h: 32, offsetX: 0, offsetY: -16 });
  });

  it('odd sprite rows use the right half of the sheet', () => {
    // Bean Starter: row 1, 5 phases => column 6 => x = 96 + 128.
    expect(get('crop:473').sprite).toMatchObject({ x: 224, y: 0 });
  });

  it('trellis crops (Hops, Grape, Green Bean) are not passable', () => {
    for (const id of ['crop:302', 'crop:301', 'crop:473']) expect(get(id).passable, id).toBe(false);
    expect(get('crop:479').passable).toBe(true); // melon
  });

  it('tinted crops draw a colour overlay with the first TintColors entry', () => {
    const fairy = get('crop:425'); // row 31, 4 phases
    expect(fairy.sprite.overlays).toEqual([
      { texture: tex('TileSheets/crops'), x: 6 * 16 + 128, y: 15 * 32, w: 16, h: 32, offsetX: 0, offsetY: -16, tint: '#BB00FF' },
    ]);
    expect(get('crop:453').sprite.overlays?.[0].tint).toBe('#FF0000'); // Poppy: "Red"
    expect(get('crop:472').sprite.overlays).toBeUndefined();
  });

  it('Fiber crop draws a different row in fall and winter', () => {
    const fiber = get('crop:885'); // row 44
    expect(fiber.sprite).toMatchObject({ y: 22 * 32 });
    expect(rect(fiber.seasonSprites?.fall)).toMatchObject({ y: 22 * 32, x: 5 * 16 + 128 });
    expect(rect(fiber.seasonSprites?.winter)).toMatchObject({ y: 23 * 32 });
    expect(fiber.seasonSprites?.summer).toBeUndefined();
    expect(get('crop:472').seasonSprites).toBeUndefined();
  });
});

describe('trees and bushes', () => {
  it.runIf(contentPresent)('every fruit tree is present, footprint 1x1', () => {
    for (const key of Object.keys(data<Record<string, unknown>>('FruitTrees'))) {
      expect(get(`fruitTree:${key}`), key).toMatchObject({ kind: 'fruitTree', layer: 'main', footprint: { w: 1, h: 1 }, passable: false });
    }
  });

  it('Cherry tree: mature trunk + seasonal crown', () => {
    const cherry = get('fruitTree:628'); // TextureSpriteRow 0
    expect(cherry.name).toBe('Cherry');
    expect(rect(cherry.sprite)).toEqual({ texture: tex('TileSheets/fruitTrees'), x: 384, y: 48, w: 48, h: 32, offsetX: -16, offsetY: -16 });
    expect(cherry.sprite.overlays).toEqual([{ texture: tex('TileSheets/fruitTrees'), x: 192, y: 0, w: 48, h: 64, offsetX: -16, offsetY: -64 }]);
    expect(cherry.seasonSprites?.summer?.overlays?.[0]).toMatchObject({ x: 240 });
    expect(cherry.seasonSprites?.winter?.overlays?.[0]).toMatchObject({ x: 336 });
    expect(get('fruitTree:633').sprite.y).toBe(5 * 80 + 48); // Apple, row 5
  });

  it.runIf(contentPresent)('every SeedPlantable wild tree is present (one entry per seed); non-plantable absent', () => {
    const trees = data<Record<string, { SeedPlantable: boolean; SeedItemId: string | null }>>('WildTrees');
    const seeds = new Map<string, string>(); // seed → first tree key
    for (const [key, t] of Object.entries(trees)) {
      if (t.SeedPlantable && t.SeedItemId && !seeds.has(t.SeedItemId)) seeds.set(t.SeedItemId, key);
    }
    for (const [seed, key] of seeds) expect(get(`tree:${key}`), key).toMatchObject({ kind: 'wildTree', meta: { seedItemId: seed } });
    expect(catalog.items.filter((i) => i.kind === 'wildTree')).toHaveLength(seeds.size);
    for (const key of ['6', '9']) expect(byId.has(`tree:${key}`), key).toBe(false); // palms: SeedPlantable false
  });

  it('canBeTapped (WildTreeData.CanBeTapped) for tappable trees; Mossy because its random variant 12 is tappable', () => {
    const tapped = catalog.items.filter((i) => i.kind === 'wildTree' && i.meta?.canBeTapped).map((i) => i.id).sort();
    expect(tapped).toEqual(['tree:1', 'tree:10', 'tree:13', 'tree:2', 'tree:3', 'tree:7', 'tree:8']);
  });

  it('Mossy Seed trees collapse to one entry drawn as the first variant', () => {
    const mossy = get('tree:10');
    expect(mossy.meta).toMatchObject({ seedItemId: 'MossySeed', randomVariants: '10,11,12' });
    expect(mossy.sprite.texture).toBe(tex('TerrainFeatures/tree1_greenRain'));
    for (const key of ['11', '12']) expect(byId.has(`tree:${key}`), key).toBe(false);
  });

  it('Oak: mature stump + crown, per-season textures', () => {
    const oak = get('tree:1');
    expect(oak).toMatchObject({ footprint: { w: 1, h: 1 }, passable: false, layer: 'main' });
    expect(rect(oak.sprite)).toEqual({ texture: tex('TerrainFeatures/tree1_spring'), x: 32, y: 96, w: 16, h: 32, offsetX: 0, offsetY: -16 });
    expect(oak.sprite.overlays).toEqual([{ texture: tex('TerrainFeatures/tree1_spring'), x: 0, y: 0, w: 48, h: 96, offsetX: -16, offsetY: -80 }]);
    expect(oak.seasonSprites?.winter?.texture).toBe(tex('TerrainFeatures/tree1_winter'));
    expect(oak.seasonSprites?.winter?.overlays?.[0].texture).toBe(tex('TerrainFeatures/tree1_winter'));
  });

  it('season sprites only where the game draws differently', () => {
    expect(get('tree:13').seasonSprites).toBeUndefined(); // mystic: same texture every season
    expect(Object.keys(get('tree:3').seasonSprites ?? {}).sort()).toEqual(['fall', 'winter']); // pine: summer uses spring
    const mushroom = get('tree:7'); // IsStumpDuringWinter
    expect(mushroom.seasonSprites?.winter).toEqual({ texture: tex('TerrainFeatures/mushroom_tree'), x: 32, y: 96, w: 16, h: 32, offsetX: 0, offsetY: -16 });
  });

  it('tea bush: mature sprite per season', () => {
    const tea = get('bush:tea');
    expect(tea).toMatchObject({ kind: 'bush', layer: 'main', footprint: { w: 1, h: 1 }, passable: false });
    expect(tea.sprite).toEqual({ texture: tex('TileSheets/bushes'), x: 32, y: 256, w: 16, h: 32, offsetX: 0, offsetY: -16 });
    expect(tea.seasonSprites?.summer).toMatchObject({ x: 96, y: 256 });
    expect(tea.seasonSprites?.fall).toMatchObject({ x: 32, y: 288 });
    expect(tea.seasonSprites?.winter).toMatchObject({ x: 96, y: 288 });
  });
});

describe('furniture', () => {
  it('outdoor-allowed furniture is present with its bounding-box footprint', () => {
    expect(get('(F)0')).toMatchObject({ name: 'Oak Chair', kind: 'furniture', layer: 'main', footprint: { w: 1, h: 1 }, passable: false });
    // Butterfly Hutch: placement 2, sprite 2x3 tiles, bounding box 2x1.
    const hutch = get('(F)1971');
    expect(hutch.footprint).toEqual({ w: 2, h: 1 });
    expect(hutch.sprite).toMatchObject({ w: 32, h: 48, offsetX: 0, offsetY: 16 - 48 });
    expect(get('(F)BirdHouse').footprint).toEqual({ w: 1, h: 1 }); // placement 1 (outdoors only)
    expect(get('(F)724').footprint).toEqual({ w: 2, h: 1 }); // Coffee Table (table => restriction 2)
    expect(get('(F)SixPackRings').passable).toBe(true); // rug
    expect(get('(F)Clothesline').sprite.texture).toBe(tex('TileSheets/furniture_3'));
  });

  it('rotatable furniture: one item per rotation (Furniture.updateRotation), only the default listed', () => {
    const bench = get('(F)192'); // Oak Bench, bench type: 4 rotations, 2x2 sprite, 2x1 box
    expect(bench.rotations).toEqual(['(F)192', '(F)192@1', '(F)192@2', '(F)192@3']);
    expect(bench.rotationOf).toBeUndefined();
    const [, r1, r2, r3] = bench.rotations!.map(get);
    expect(r1).toMatchObject({ rotationOf: '(F)192', footprint: { w: 1, h: 2 } });
    expect(r1.sprite).toMatchObject({ x: bench.sprite.x + 32, w: 16, h: 48, offsetY: 32 - 48 });
    expect(r2).toMatchObject({ footprint: { w: 2, h: 1 } });
    expect(r2.sprite.x).toBe(bench.sprite.x + 32 + 16);
    expect(r3.sprite).toMatchObject({ x: r1.sprite.x, flipX: true });
    expect(get('(F)0').rotations).toHaveLength(4); // chairs: square box, side by side in the sheet
    expect(get('(F)0@3').sprite).toMatchObject({ x: 16, flipX: true });
  });

  it('indoor-only, wall and bed furniture is excluded', () => {
    for (const id of [
      '(F)1228', // rug, default restriction 0
      '(F)1443', // lamp
      '(F)2048', // bed
      '(F)1466', '(F)RetroTV', // TVs (name contains "TV")
      '(F)1539', '(F)1614', '(F)2734', // painting, window, sconce: need a wall
      '(F)1293', // Industrial Pipe: wall-mounted special case
      '(F)704', '(F)2304', '(F)1283', '(F)1792', // dresser, fish tank, bookcase, fireplace
    ]) expect(byId.has(id), id).toBe(false);
  });
});
