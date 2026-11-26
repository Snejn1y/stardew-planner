import { describe, it, expect } from 'vitest';
import { aoeTiles } from '../../../src/stardew/rules/aoe';
import { item, key, loadFarm, rectTiles } from './helpers';

const map = loadFarm('standard');
const sorted = (t: [number, number][]) => t.map(key).sort();

describe('aoeTiles', () => {
  it('game wins over the brief: Iridium Sprinkler at (10,10) waters the full 5x5 incl. its own tile (Object.GetSprinklerTiles, radius 2)', () => {
    const t = aoeTiles(item('(O)645'), 10, 10, map);
    expect(t).toHaveLength(25);
    expect(sorted(t)).toEqual(sorted(rectTiles(8, 8, 5, 5)));
  });

  it('basic Sprinkler: the 4 adjacent tiles (getAdjacentTileLocations); Quality: the 3x3', () => {
    expect(sorted(aoeTiles(item('(O)599'), 10, 10, map))).toEqual(sorted([[9, 10], [11, 10], [10, 9], [10, 11]]));
    expect(sorted(aoeTiles(item('(O)621'), 10, 10, map))).toEqual(sorted(rectTiles(9, 9, 3, 3)));
  });

  it('Scarecrow: Vector2.Distance < 9 (Farm.addCrows); at the map corner the tiles are clipped', () => {
    const sc = item('(BC)8');
    const full = aoeTiles(sc, 30, 30, map);
    const expected: [number, number][] = [];
    for (let y = 22; y <= 38; y++) for (let x = 22; x <= 38; x++) if ((x - 30) ** 2 + (y - 30) ** 2 < 81) expected.push([x, y]);
    expect(sorted(full)).toEqual(sorted(expected));
    expect(full.some(([x, y]) => x === 39 || y === 21)).toBe(false); // distance exactly 9 is outside

    const corner = aoeTiles(sc, 0, 0, map);
    expect(corner.length).toBeGreaterThan(0);
    expect(corner.every(([x, y]) => x >= 0 && y >= 0 && x < map.width && y < map.height)).toBe(true);
    expect(sorted(corner)).toEqual(sorted(expected.map(([x, y]) => [x - 30, y - 30] as [number, number]).filter(([x, y]) => x >= 0 && y >= 0)));
  });

  it('Deluxe Scarecrow radius 17', () => {
    const t = aoeTiles(item('(BC)167'), 40, 40, map);
    expect(t.some(([x, y]) => x === 56 && y === 40)).toBe(true);
    expect(t.some(([x, y]) => x === 57 && y === 40)).toBe(false);
  });

  it('Bee House: Manhattan distance <= 5 (Utility.findCloseFlower BFS bound), 61 tiles', () => {
    const t = aoeTiles(item('(BC)10'), 20, 20, map);
    expect(t).toHaveLength(61);
    expect(t.every(([x, y]) => Math.abs(x - 20) + Math.abs(y - 20) <= 5)).toBe(true);
  });

  it('Junimo Hut at (20,20): i in [x-7, x+9], j in [y-7, y+9] (JunimoHut.areThereMatureCropsWithinRadius)', () => {
    const t = aoeTiles(item('(BLD)Junimo Hut'), 20, 20, map);
    expect(sorted(t)).toEqual(sorted(rectTiles(13, 13, 17, 17)));
  });

  it('items without an AOE → none; clipping at the far edge', () => {
    expect(aoeTiles(item('(BC)130'), 5, 5, map)).toEqual([]);
    const edge = aoeTiles(item('(O)645'), map.width - 1, map.height - 1, map);
    expect(sorted(edge)).toEqual(sorted(rectTiles(map.width - 3, map.height - 3, 3, 3)));
  });
});
