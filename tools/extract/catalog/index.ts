import type { Catalog, CatalogItem } from '../../../src/stardew/data/types';
import { copyTextures } from '../textures';
import { buildCatalogCore, writeCatalog } from './core';
import { buildCrops, buildHoeDirt } from './crops';
import { buildFences } from './fences';
import { buildFlooring } from './flooring';
import { buildFurniture } from './furniture';
import { buildFruitTrees, buildTeaBush, buildWildTrees } from './trees';

export { CATALOG_PATH } from './core';

/** Everything a player can place on the farm. */
export function buildCatalogItems(): CatalogItem[] {
  return [
    ...buildCatalogCore(),
    ...buildFlooring(),
    ...buildFences(),
    buildHoeDirt(),
    ...buildCrops(),
    ...buildFruitTrees(),
    ...buildWildTrees(),
    buildTeaBush(),
    ...buildFurniture(),
  ];
}

/** Builds the full catalog, copies its textures and writes catalog.json. */
export function buildCatalog(): Catalog {
  const items = buildCatalogItems();
  const seen = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) throw new Error(`duplicate catalog id ${id}`);
    seen.add(id);
  }
  copyTextures(items);
  writeCatalog(items);
  return { items };
}
