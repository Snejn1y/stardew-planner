/** Port of GameLocation.CheckItemPlantRules for planting in the ground of the farm. */

export interface PlantableRule {
  Id: string;
  Condition: string | null;
  PlantedIn: 'Ground' | 'GardenPot' | 'Any';
  Result: 'Default' | 'Allow' | 'Deny';
}

/** The farm as a game-state-query target: outdoors, location context "Default". */
const FARM = { outdoors: true, context: 'Default' };

/** GameStateQuery.CheckConditions for the queries used by plant rules, evaluated on the farm ("Here"). */
function checkCondition(condition: string | null): boolean {
  if (condition == null || condition.trim() === '') return true;
  return condition.split(',').every((raw) => {
    let q = raw.trim();
    const negate = q.startsWith('!');
    if (negate) q = q.slice(1);
    const [name, ...args] = q.split(/\s+/);
    if (args[0]?.toLowerCase() !== 'here') throw new Error(`unsupported plant rule query target: ${raw}`);
    let result: boolean;
    switch (name.toUpperCase()) {
      case 'LOCATION_IS_OUTDOORS': result = FARM.outdoors; break;
      case 'LOCATION_IS_INDOORS': result = !FARM.outdoors; break;
      case 'LOCATION_CONTEXT': result = args.slice(1).includes(FARM.context); break;
      default: throw new Error(`unsupported plant rule query: ${raw}`);
    }
    return negate ? !result : result;
  });
}

/**
 * Whether the item may be planted in the farm's ground. defaultAllowed is the location's default:
 * CanPlantSeedsHere uses Data/Locations CanPlantHere (true for every farm), CanPlantTreesHere is true on a Farm.
 */
export function canPlantOnFarm(rules: PlantableRule[] | null | undefined, defaultAllowed = true): boolean {
  for (const rule of rules ?? []) {
    if (rule.PlantedIn === 'GardenPot') continue; // PlantableRule.ShouldApplyWhen(isGardenPot: false)
    if (!checkCondition(rule.Condition)) continue;
    if (rule.Result === 'Allow') return true;
    if (rule.Result === 'Deny') return false;
    return defaultAllowed;
  }
  return defaultAllowed;
}
