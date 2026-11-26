import { describe, it, expect } from 'vitest';
import type { FarmMap, FarmTypeId } from '../../../src/stardew/data/types';
import { canPlace } from '../../../src/stardew/rules/place';
import { planWarnings } from '../../../src/stardew/rules/warnings';
import { ctxOf, defaults, findOpenArea, loadFarm, pl } from './helpers';

const map = loadFarm('standard');
const base = defaults(map);
const { x: X, y: Y } = findOpenArea(map, 12);
const OK = { ok: true, badTiles: [] };
const CHEST = '(BC)130';
const TORCH = '(O)93';
const FLOOR = '(FL)0';
const RUG = '(F)SixPackRings';
const at = (...extra: ReturnType<typeof pl>[]) => ctxOf(map, [...base, ...extra]);

const FARMS: FarmTypeId[] = ['standard', 'riverland', 'forest', 'hilltop', 'wilderness', 'fourcorners', 'beach', 'meadowlands'];

describe('planWarnings on the default farms', () => {
  it.each(FARMS)('a fresh %s farm has no warnings', (farm) => {
    const m = loadFarm(farm);
    expect(planWarnings(ctxOf(m, defaults(m)))).toEqual([]);
  });
});

describe('per-farm limits only warn', () => {
  it('two Gold Clocks → both placeable, one onePerFarm warning', () => {
    const a = pl('(BLD)Gold Clock', X, Y);
    expect(canPlace(at(a), '(BLD)Gold Clock', X + 4, Y)).toEqual(OK);
    const b = pl('(BLD)Gold Clock', X + 4, Y);
    expect(planWarnings(at(a, b)).filter((w) => w.kind === 'onePerFarm')).toEqual([{ kind: 'onePerFarm', itemId: '(BLD)Gold Clock', uids: [a.uid, b.uid] }]);
    expect(planWarnings(at(a)).filter((w) => w.kind === 'onePerFarm')).toEqual([]);
  });
  it('Mini-Obelisk: a third one is placeable and warned (game limit 2)', () => {
    const ms = [pl('(BC)238', X, Y), pl('(BC)238', X + 1, Y)];
    expect(planWarnings(at(...ms)).filter((w) => w.kind === 'onePerFarm')).toEqual([]);
    const third = pl('(BC)238', X + 2, Y);
    expect(canPlace(at(...ms), '(BC)238', X + 2, Y)).toEqual(OK);
    expect(planWarnings(at(...ms, third))).toContainEqual({ kind: 'onePerFarm', itemId: '(BC)238', uids: [...ms, third].map((p) => p.uid) });
  });
});

describe('doorBlocked', () => {
  // Barn 7x4 at (X,Y): human door (1,3) → tile (X+1, Y+4); animal door rect (3,3,2,1) → row (X+3..X+4, Y+4).
  const barn = pl('(BLD)Barn', X, Y);
  const doors = (...extra: ReturnType<typeof pl>[]) => planWarnings(at(barn, ...extra)).filter((w) => w.kind === 'doorBlocked');
  it('a clear barn has no door warnings', () => {
    expect(doors()).toEqual([]);
  });
  it('a chest in front of the human door → human', () => {
    expect(doors(pl(CHEST, X + 1, Y + 4))).toEqual([{ kind: 'doorBlocked', uid: barn.uid, door: 'human' }]);
  });
  it('passable things (flooring, torch, rug) do not block', () => {
    expect(doors(pl(TORCH, X + 1, Y + 4), pl(FLOOR, X + 3, Y + 4), pl(RUG, X + 4, Y + 4))).toEqual([]);
  });
  it('animal door: blocked only when the whole row in front is blocked', () => {
    expect(doors(pl(CHEST, X + 3, Y + 4))).toEqual([]);
    expect(doors(pl(CHEST, X + 3, Y + 4), pl('fence:322', X + 4, Y + 4))).toEqual([{ kind: 'doorBlocked', uid: barn.uid, door: 'animal' }]);
  });
  it('map obstacles block too', () => {
    const i = (Y + 4) * map.width + X + 1;
    const m: FarmMap = { ...map, hasBuildingsTile: Array.from(map.hasBuildingsTile, (v, j) => (j === i ? 1 : v)) };
    expect(planWarnings(ctxOf(m, [...base, barn])).filter((w) => w.kind === 'doorBlocked')).toEqual([{ kind: 'doorBlocked', uid: barn.uid, door: 'human' }]);
  });
});

