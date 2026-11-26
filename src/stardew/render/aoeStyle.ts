/** How zones and coverage gaps are drawn (shared by the scene and the map legend). */
import type { CatalogItem } from '../data/types';

/** Zone kinds drawn apart when every zone is shown: sprinklers filled, the rest outlined in their colour. */
export type AoeKind = 'water' | 'scarecrow' | 'bees' | 'junimo';
export const AOE_COLORS: Record<AoeKind, number> = { water: 0x3fa9f5, scarecrow: 0xff9a1f, bees: 0xf2d14a, junimo: 0x5bd16a };
/** Tilled soil no sprinkler reaches. */
export const DRY_COLOR = 0xe0402a;
/** A crop no scarecrow covers. */
export const CROW_COLOR = 0xff9a1f;

export function aoeKind(item: CatalogItem): AoeKind | null {
  if (!item.aoe) return null;
  if (item.category === 'Sprinklers') return 'water';
  if (item.category === 'Scarecrows') return 'scarecrow';
  if (item.kind === 'building') return 'junimo';
  return 'bees';
}
