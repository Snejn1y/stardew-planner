import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { FarmMap } from '../../src/stardew/data/types';
import { eitherPropEquals, getProp } from '../../src/stardew/data/tileProps';

const map = {
  width: 3,
  props: {
    Back: {
      0: { index: { NoSpawn: 'T', CanPlantTrees: 'T' }, tile: { NoSpawn: 'All' } },
      1: { index: { Diggable: 'T' } },
      2: { tile: { Type: 'Stone' } },
    },
    Buildings: {},
  },
} as unknown as FarmMap;

describe('getProp (GameLocation.doesTileHaveProperty)', () => {
  it('per-tile property wins over tileset property', () => {
    expect(getProp(map, 'Back', 0, 0, 'NoSpawn')).toBe('All');
    expect(getProp(map, 'Back', 0, 0, 'CanPlantTrees')).toBe('T');
    expect(getProp(map, 'Back', 1, 0, 'Diggable')).toBe('T');
  });
  it('ignoreTileSheet reads only per-tile properties', () => {
    expect(getProp(map, 'Back', 0, 0, 'CanPlantTrees', { ignoreTileSheet: true })).toBeUndefined();
    expect(getProp(map, 'Back', 1, 0, 'Diggable', { ignoreTileSheet: true })).toBeUndefined();
    expect(getProp(map, 'Back', 2, 0, 'Type', { ignoreTileSheet: true })).toBe('Stone');
  });
  it('tileSheetOnly reads only tileset properties', () => {
    expect(getProp(map, 'Back', 0, 0, 'NoSpawn', { tileSheetOnly: true })).toBe('T');
    expect(getProp(map, 'Back', 2, 0, 'Type', { tileSheetOnly: true })).toBeUndefined();
  });
  it('missing tile / property / out of range → undefined; names are case-sensitive', () => {
    expect(getProp(map, 'Buildings', 0, 0, 'NoSpawn')).toBeUndefined();
    expect(getProp(map, 'Back', 0, 0, 'nospawn')).toBeUndefined();
    expect(getProp(map, 'Back', -1, 0, 'NoSpawn')).toBeUndefined();
    expect(getProp(map, 'Back', 3, 0, 'NoSpawn')).toBeUndefined();
  });
});

describe('eitherPropEquals (GameLocation.doesEitherTileOrTileIndexPropertyEqual)', () => {
  it('true if either source equals the value (exact, case-sensitive)', () => {
    expect(eitherPropEquals(map, 'Back', 0, 0, 'NoSpawn', 'T')).toBe(true);
    expect(eitherPropEquals(map, 'Back', 0, 0, 'NoSpawn', 'All')).toBe(true);
    expect(eitherPropEquals(map, 'Back', 0, 0, 'NoSpawn', 'all')).toBe(false);
    expect(eitherPropEquals(map, 'Back', 0, 0, 'NoSpawn', 'F')).toBe(false);
    expect(eitherPropEquals(map, 'Back', 2, 0, 'Type', 'Stone')).toBe(true);
    expect(eitherPropEquals(map, 'Buildings', 0, 0, 'Type', 'Stone')).toBe(false);
  });

  it('real standard farm (79,16): tileset NoSpawn T + CanPlantTrees T, instance NoSpawn All', () => {
    const farm: FarmMap = JSON.parse(readFileSync('public/game-data/stardew/farms/standard.json', 'utf8'));
    expect(farm.props.Back[16 * farm.width + 79]).toMatchObject({ index: { NoSpawn: 'T', CanPlantTrees: 'T' }, tile: { NoSpawn: 'All' } });
    expect(getProp(farm, 'Back', 79, 16, 'NoSpawn')).toBe('All');
    expect(getProp(farm, 'Back', 79, 16, 'NoSpawn', { ignoreTileSheet: true })).toBe('All');
    expect(getProp(farm, 'Back', 79, 16, 'CanPlantTrees', { ignoreTileSheet: true })).toBeUndefined();
    expect(eitherPropEquals(farm, 'Back', 79, 16, 'CanPlantTrees', 'T')).toBe(true);
    expect(eitherPropEquals(farm, 'Back', 79, 16, 'NoSpawn', 'T')).toBe(true);
  });
});
