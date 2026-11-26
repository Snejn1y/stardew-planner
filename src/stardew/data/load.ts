import type { Catalog, FarmMap, FarmTypeId } from './types';

/** Resolves a data URL that is relative to the app base (as stored in catalog and farm JSON). */
export function assetUrl(rel: string): string {
  return encodeURI(`${import.meta.env.BASE_URL}${rel}`);
}

async function fetchJson<T>(rel: string): Promise<T> {
  const res = await fetch(assetUrl(rel));
  if (!res.ok) throw new Error(`Failed to load ${rel}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function loadFarm(id: FarmTypeId): Promise<FarmMap> {
  return fetchJson<FarmMap>(`game-data/stardew/farms/${id}.json`);
}

export function loadCatalog(): Promise<Catalog> {
  return fetchJson<Catalog>('game-data/stardew/catalog.json');
}
