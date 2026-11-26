import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, it, expect } from 'vitest';
import type { FarmMap } from '../../src/stardew/data/types';
import { CONTENT_DIR, FARMS } from '../../tools/extract/config';
import { buildableRect, defaultBuildings, isBushDestroyable, seasonalSheet, FARMS_OUT_DIR, SEASONS } from '../../tools/extract/maps';
import { parseTmx } from '../../tools/extract/tmx';

const contentPresent = existsSync(CONTENT_DIR);
const load = (id: string): FarmMap => JSON.parse(readFileSync(join(FARMS_OUT_DIR, `${id}.json`), 'utf8'));

describe('farm maps (generated output)', () => {
  it('standard farm', () => {
    const farm = load('standard');
    if (contentPresent) {
      const tmx = parseTmx(readFileSync(join(CONTENT_DIR, 'Maps/Farm.tmx'), 'utf8'));
      expect([farm.width, farm.height]).toEqual([tmx.width, tmx.height]);
    }
    expect([farm.width, farm.height]).toEqual([80, 65]);
    expect(farm.defaultBuildings.map((b) => b.typeId)).toEqual(['Farmhouse', 'Greenhouse', 'Shipping Bin', 'Pet Bowl']);
    expect(farm.hasBack).toHaveLength(80 * 65);
    expect(farm.hasBuildingsTile).toHaveLength(80 * 65);
  });

  it('beach farm has water tiles', () => {
    expect(Object.values(load('beach').props.Back).some((p) => 'Water' in (p.index ?? {}) || 'Water' in (p.tile ?? {}))).toBe(true);
  });

  it.each(FARMS.map((f) => f.id))('%s backgrounds exist and measure width*16 x height*16', async (id) => {
    const farm = load(id);
    for (const season of SEASONS) {
      for (const part of ['below', 'above'] as const) {
        const url = farm.backgrounds[season][part];
        expect(url).toBe(`game-data/stardew/farms/${id}/${season}-${part}.png`);
        const meta = await sharp(join('public', url)).metadata();
        expect([meta.width, meta.height]).toEqual([farm.width * 16, farm.height * 16]);
      }
    }
  });
});

describe('ported game rules', () => {
  it('default building fallbacks (Farm.GetStarter*Location)', () => {
    expect(defaultBuildings('standard', {})).toEqual([
      { typeId: 'Farmhouse', x: 59, y: 12 },
      { typeId: 'Greenhouse', x: 25, y: 10 },
      { typeId: 'Shipping Bin', x: 71, y: 14 },
      { typeId: 'Pet Bowl', x: 53, y: 7 },
    ]);
    expect(defaultBuildings('meadowlands', {}).map((b) => b.typeId)).toEqual(['Farmhouse', 'Greenhouse', 'Shipping Bin', 'Pet Bowl', 'Coop']);
    expect(defaultBuildings('fourcorners', {})[1]).toEqual({ typeId: 'Greenhouse', x: 36, y: 29 });
    expect(defaultBuildings('beach', {})[1]).toEqual({ typeId: 'Greenhouse', x: 14, y: 14 });
  });

  it('default buildings read map properties (Meadowlands)', () => {
    expect(load('meadowlands').defaultBuildings).toEqual([
      { typeId: 'Farmhouse', x: 76, y: 16 },
      { typeId: 'Greenhouse', x: 37, y: 19 },
      { typeId: 'Shipping Bin', x: 88, y: 18 },
      { typeId: 'Pet Bowl', x: 91, y: 14 },
      { typeId: 'Coop', x: 54, y: 9 },
    ]);
    expect(load('beach').defaultBuildings[3]).toEqual({ typeId: 'Pet Bowl', x: 78, y: 21 });
  });

  it('buildable rect from ValidBuildRect, Empty = whole map', () => {
    expect(buildableRect({})).toBeNull();
    expect(buildableRect({ ValidBuildRect: '0 0 0 0' })).toBeNull();
    expect(buildableRect({ ValidBuildRect: '1 2 30 40' })).toEqual({ x: 1, y: 2, w: 30, h: 40 });
  });

  it('bush destroyability (Bush.isDestroyable on Farm)', () => {
    expect(isBushDestroyable('standard', 2, 10, 10)).toBe(false);
    expect(isBushDestroyable('riverland', 1, 32, 11)).toBe(true);
    expect(isBushDestroyable('riverland', 1, 43, 11)).toBe(false);
    expect(isBushDestroyable('forest', 0, 13, 35)).toBe(true);
    expect(isBushDestroyable('meadowlands', 0, 50, 50)).toBe(false);
    expect(isBushDestroyable('meadowlands', 3, 50, 50)).toBe(true);
  });

  it('seasonal tilesheet names (GameLocation.GetSeasonalTilesheetName)', () => {
    expect(seasonalSheet('spring_outdoorsTileSheet', 'fall')).toBe('fall_outdoorsTileSheet');
    expect(seasonalSheet('paths', 'winter')).toBe('paths');
    expect(seasonalSheet('Maps/spring_town', 'summer')).toBe('Maps/summer_town');
  });
});
