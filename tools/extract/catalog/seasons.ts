import type { CatalogItem, Season, SpriteRef } from '../../../src/stardew/data/types';

export const SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];

/** Game Season enum name ("Spring") → Season. */
export const toSeason = (s: string): Season => s.toLowerCase() as Season;

/**
 * The spring sprite plus only those seasons whose drawn sprite differs from it.
 * `draw(season)` must mirror what the game draws in that season.
 */
export function seasonalSprites(draw: (season: Season) => SpriteRef): Pick<CatalogItem, 'sprite' | 'seasonSprites'> {
  const sprite = draw('spring');
  const base = JSON.stringify(sprite);
  const seasonSprites: Partial<Record<Season, SpriteRef>> = {};
  for (const s of SEASONS.slice(1)) {
    const other = draw(s);
    if (JSON.stringify(other) !== base) seasonSprites[s] = other;
  }
  return Object.keys(seasonSprites).length ? { sprite, seasonSprites } : { sprite };
}
