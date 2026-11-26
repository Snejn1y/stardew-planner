import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { Catalog, CatalogItem } from '../../src/stardew/data/types';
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
const sortTiles = (t: [number, number][]) => [...t].map(([x, y]) => `${x},${y}`).sort();

describe('catalog core (generated output)', () => {
  it('ids are unique', () => {
    expect(byId.size).toBe(catalog.items.length);
  });

  it('Barn: 7x4 building with an animal door', () => {
    const barn = get('(BLD)Barn');
    expect(barn.kind).toBe('building');
    expect(barn.name).toBe('Barn');
    expect(barn.footprint).toEqual({ w: 7, h: 4 });
    expect(barn.doors?.animal).toEqual([3, 3]);
    expect(barn.doors?.human).toEqual([1, 3]);
    expect(barn.passable).toBe(false);
  });

  it.runIf(contentPresent)('every Data/Buildings entry is present', () => {
    const data = JSON.parse(readFileSync(join(CONTENT_DIR, 'Data/Buildings.json'), 'utf8'));
    for (const key of Object.keys(data)) expect(byId.has(`(BLD)${key}`), key).toBe(true);
  });

  it('farm buildings incl. wizard ones, cabin, shipping bin, pet bowl', () => {
    for (const k of ['Junimo Hut', 'Earth Obelisk', 'Water Obelisk', 'Desert Obelisk', 'Island Obelisk', 'Gold Clock', 'Cabin', 'Shipping Bin', 'Pet Bowl']) {
      expect(get(`(BLD)${k}`).kind).toBe('building');
    }
  });

  it('Farmhouse and Greenhouse are movable only', () => {
    expect(get('(BLD)Farmhouse').meta?.movableOnly).toBe(true);
    expect(get('(BLD)Greenhouse').meta?.movableOnly).toBe(true);
    expect(get('(BLD)Barn').meta?.movableOnly).toBeUndefined();
  });

  it('Farmhouse collision map and draw offset', () => {
    const fh = get('(BLD)Farmhouse');
    expect(fh.footprint).toEqual({ w: 9, h: 5 });
    // Row 3 "XOOOOOOOX" and row 4 "XXXXOOOXXX" (x=9 lies in the AdditionalTilePropertyRadius ring).
    expect(fh.blocked).toContainEqual([0, 3]);
    expect(fh.blocked).not.toContainEqual([1, 3]);
    expect(fh.blocked).not.toContainEqual([5, 4]);
    expect(fh.blocked).toContainEqual([9, 4]);
    // DrawOffset "-16, 2"; SourceRect 160x144 drawn bottom-aligned to the 5-tile footprint.
    expect(fh.sprite).toMatchObject({ x: 0, y: 0, w: 160, h: 144, offsetX: -16, offsetY: 5 * 16 - 144 + 2 });
  });

  it('building sprite bottom aligns with footprint bottom', () => {
    const barn = get('(BLD)Barn');
    expect(barn.sprite).toMatchObject({ texture: 'game-data/stardew/textures/Buildings/Barn.png', w: 112, h: 112, offsetX: 0, offsetY: 4 * 16 - 112 });
    const hut = get('(BLD)Junimo Hut');
    expect(hut.sprite).toMatchObject({ x: 0, y: 0, w: 48, h: 64, offsetY: 2 * 16 - 64 });
  });

  it('sprinklers have GetSprinklerTiles aoe (radius 0/1/2)', () => {
    const tiles = (id: string) => {
      const aoe = get(id).aoe;
      if (aoe?.kind !== 'tiles') throw new Error(`${id} aoe ${JSON.stringify(aoe)}`);
      return aoe.tiles;
    };
    expect(sortTiles(tiles('(O)599'))).toEqual(sortTiles([[0, -1], [1, 0], [0, 1], [-1, 0]]));
    // GetSprinklerTiles includes the sprinkler's own tile for radius > 0 (the brief's 8/24 excluded it).
    expect(tiles('(O)621')).toHaveLength(9);
    expect(tiles('(O)645')).toHaveLength(25);
    expect(tiles('(O)645')).toContainEqual([-2, -2]);
    expect(tiles('(O)645')).toContainEqual([2, 2]);
    expect(get('(O)645').category).toBe('Sprinklers');
  });

  it('scarecrows use GetRadiusForScarecrow with Vector2.Distance', () => {
    expect(get('(BC)8').aoe).toEqual({ kind: 'radius', r: 9, metric: 'euclid', strict: true });
    expect(get('(BC)167').aoe).toEqual({ kind: 'radius', r: 17, metric: 'euclid', strict: true });
    expect(get('(BC)110').aoe).toEqual({ kind: 'radius', r: 9, metric: 'euclid', strict: true }); // Rarecrow
    expect(get('(BC)8').meta?.aoeStrict).toBeUndefined();
  });

  it('buildings carry their draw layers: closed animal doors behind, the mailbox in front', () => {
    const barn = get('(BLD)Barn').sprite;
    // Building.draw: layer at (DrawPosition - (0, sourceRect.Height)) from the footprint bottom-left; closed door last.
    expect(barn.underlays?.at(-1)).toMatchObject({ x: 0, y: 112, w: 32, h: 12, offsetX: 48, offsetY: 4 * 16 - 112 + 84 });
    expect(barn.overlays).toBeUndefined();
    expect(get('(BLD)Coop').sprite.underlays?.at(-1)).toMatchObject({ x: 0, y: 112, w: 16, h: 16, offsetX: 32 });
    expect(get('(BLD)Farmhouse').sprite.overlays).toEqual([
      expect.objectContaining({ texture: expect.stringContaining('Buildings/Mailbox.png'), offsetX: 146, offsetY: 5 * 16 - 144 + 112 }),
    ]);
    expect(get('(BLD)Pet Bowl').sprite.underlays).toHaveLength(1); // drawBackground: the bowl's base
    // Wood Chair is two game items, one per facing: one item with two rotations.
    expect(get('(BC)26').rotations).toEqual(['(BC)26', '(BC)27']);
    expect(get('(BC)27').rotationOf).toBe('(BC)26');
    expect(get('(BC)79').rotations).toEqual(['(BC)79', '(BC)80']);
    expect(get('(BC)82').rotationOf).toBe('(BC)81');
    // FishPond.draw: tinted water base under the frame, netting above.
    const pond = get('(BLD)Fish Pond').sprite;
    expect(pond.underlays).toEqual([expect.objectContaining({ x: 0, y: 80, w: 80, h: 80, offsetY: 0, tint: '#3C7E96' })]);
    expect(pond.overlays?.at(-1)).toMatchObject({ x: 80, y: 0, w: 80, h: 48, offsetY: -32 });
    // Chest-only layers (the Mill's shaft) are not drawn on an empty building.
    expect(get('(BLD)Mill').sprite.overlays).toHaveLength(1);
  });

  it('working equipment outside Data/Machines is listed with the machines', () => {
    for (const id of ['(BC)StatueOfBlessings', '(BC)StatueOfTheDwarfKing', '(BC)238', '(BC)239', '(BC)165']) {
      expect(get(id).category).toBe('Machines');
    }
    expect(get('(BC)238').meta).toMatchObject({ maxPerFarm: 2 });
  });

  it('bee house uses findCloseFlower range 5 (manhattan)', () => {
    expect(get('(BC)10').aoe).toEqual({ kind: 'radius', r: 5, metric: 'manhattan', strict: false });
    expect(get('(BC)10').category).toBe('Machines');
  });

  it('Junimo Hut aoe is the JunimoHut harvest loop square', () => {
    expect(get('(BLD)Junimo Hut').aoe).toEqual({ kind: 'square', minX: -7, minY: -7, maxX: 9, maxY: 9 });
  });

  it('Gold Clock and obelisks are one per farm', () => {
    for (const k of ['Gold Clock', 'Earth Obelisk', 'Water Obelisk', 'Desert Obelisk', 'Island Obelisk']) {
      expect(get(`(BLD)${k}`).onePerFarm, k).toBe(true);
    }
    expect(get('(BLD)Junimo Hut').onePerFarm).toBeUndefined();
  });

  it('big craftables and placeable objects', () => {
    const chest = get('(BC)130');
    expect(chest).toMatchObject({ name: 'Chest', kind: 'object', layer: 'main', footprint: { w: 1, h: 1 }, passable: false });
    expect(chest.sprite).toMatchObject({ texture: 'game-data/stardew/textures/TileSheets/Craftables.png', w: 16, h: 32, offsetX: 0, offsetY: -16 });
    expect(get('(O)93').passable).toBe(true); // torch
    expect(get('(O)710').meta?.requires).toBe('water'); // crab pot
    expect(get('(BC)105').meta?.requires).toBe('tree'); // tapper
    expect(get('(BC)238').meta?.maxPerFarm).toBe(2); // mini-obelisk
  });

  it('excludes non-placeable, consumed-on-placement, and Task-5 kinds', () => {
    for (const id of [
      '(BC)71', '(BC)216', '(BC)254', // staircase, mini-fridge, ostrich incubator: placementAction fails outdoors on the farm
      '(O)287', '(O)893', '(O)805', '(O)419', '(O)926', '(O)TentKit', // consumed / temporary
      '(O)688', // not_placeable tag
      '(O)472', '(O)368', '(O)628', '(O)309', // seeds, fertilizer, sapling, tree seed (later tasks)
      '(O)328', '(O)322', // floor path, fence (later tasks)
      '(O)390', // stone (not placeable)
    ]) expect(byId.has(id), id).toBe(false);
  });

  it('grass starters place persistent Grass', () => {
    for (const id of ['(O)297', '(O)BlueGrassStarter']) {
      expect(get(id), id).toMatchObject({ kind: 'object', passable: true, category: 'Grass', meta: { terrainFeature: 'grass' } });
    }
  });

  it('building placement tiles and tile properties', () => {
    expect(get('(BLD)Farmhouse').placementTiles).toEqual([
      { x: 9, y: 4, w: 1, h: 1, onlyPassable: false },
      { x: 5, y: 5, w: 1, h: 1, onlyPassable: true },
    ]);
    expect(get('(BLD)Greenhouse').placementTiles).toContainEqual({ x: 2, y: 6, w: 3, h: 2, onlyPassable: true });
    expect(get('(BLD)Barn').placementTiles).toBeUndefined();
    const bowl = get('(BLD)Pet Bowl').tileProperties;
    expect(bowl).toContainEqual({ layer: 'Back', x: 0, y: 0, w: 2, h: 2, props: { NoFurniture: 'T', Placeable: 'F' } });
    expect(bowl).toContainEqual({ layer: 'Buildings', x: 1, y: 0, w: 1, h: 1, props: { PetBowl: 'T' } });
    const porch = get('(BLD)Cabin').tileProperties?.find((g) => g.x === 0 && g.y === 2 && g.w === 5);
    expect(porch?.props).toEqual({ NoSpawn: 'All', Buildable: 'f', Diggable: null, Type: 'Wood' });
    expect(get('(BLD)Well').tileProperties).toEqual([{ layer: 'Back', x: 0, y: 0, w: 3, h: 3, props: { WaterSource: 'T' } }]);
  });

  it('AllowsFlooringUnderneath: false only for the Well, absent (= true) elsewhere', () => {
    const no = catalog.items.filter((i) => i.allowsFlooringUnderneath !== undefined);
    expect(no.map((i) => [i.id, i.allowsFlooringUnderneath])).toEqual([['(BLD)Well', false]]);
  });

  it('every sprite texture file exists', () => {
    for (const item of catalog.items) {
      expect(item.sprite.texture).toMatch(/^game-data\/stardew\/textures\/.+\.png$/);
      expect(existsSync(join('public', item.sprite.texture)), item.sprite.texture).toBe(true);
    }
  });
});
