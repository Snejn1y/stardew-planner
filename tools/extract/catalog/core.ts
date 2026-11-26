import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Catalog, CatalogItem } from '../../../src/stardew/data/types';
import { buildBigCraftables } from './bigCraftables';
import { buildBuildings } from './buildings';
import { buildObjects } from './objects';

export const CATALOG_PATH = 'public/game-data/stardew/catalog.json';

/** Buildings, big craftables and placeable objects. */
export function buildCatalogCore(): CatalogItem[] {
  return [...buildBuildings(), ...buildBigCraftables(), ...buildObjects()];
}

export function writeCatalog(items: CatalogItem[]): void {
  const catalog: Catalog = { items };
  mkdirSync(dirname(CATALOG_PATH), { recursive: true });
  writeFileSync(CATALOG_PATH, `${JSON.stringify(catalog, null, 1)}\n`);
}
