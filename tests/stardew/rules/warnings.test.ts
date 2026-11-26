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


describe('trellisNoPath (trellis crop without a walkway to harvest it)', () => {
  const BEAN = 'crop:473'; // Green Bean: meta.trellis, impassable
  const PARSNIP = 'crop:472';
  const ring = (cells: [number, number][]) => {
    const inGroup = new Set(cells.map(([x, y]) => `${x},${y}`));
    const out: ReturnType<typeof pl>[] = [];
    const seen = new Set<string>();
    for (const [x, y] of cells) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x + dx},${y + dy}`;
        if (inGroup.has(k) || seen.has(k)) continue;
        seen.add(k);
        out.push(pl(CHEST, x + dx, y + dy));
      }
    }
    return out;
  };
  const trellis = (...extra: ReturnType<typeof pl>[]) => planWarnings(at(...extra)).filter((w) => w.kind === 'trellisNoPath');
  const cx = X + 5, cy = Y + 5;

  it('a trellis crop or block with walkable tiles next to it is fine', () => {
    expect(trellis(pl(BEAN, cx, cy))).toEqual([]);
    const block = [];
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) block.push(pl(BEAN, cx + dx, cy + dy));
    expect(trellis(...block)).toEqual([]);
  });

  it('a trellis crop walled in on all 4 sides is warned; a free diagonal does not help', () => {
    const bean = pl(BEAN, cx, cy);
    expect(trellis(bean, ...ring([[cx, cy]]))).toEqual([{ kind: 'trellisNoPath', uids: [bean.uid] }]);
  });

  it('a walled-in connected group is one warning listing every crop of it', () => {
    const a = pl(BEAN, cx, cy), b = pl(BEAN, cx + 1, cy);
    expect(trellis(a, b, ...ring([[cx, cy], [cx + 1, cy]]))).toEqual([{ kind: 'trellisNoPath', uids: [a.uid, b.uid] }]);
  });

  it('one open side is enough; passable things (flooring) count as walkway', () => {
    const bean = pl(BEAN, cx, cy);
    const walls = ring([[cx, cy]]);
    expect(trellis(bean, ...walls.slice(1))).toEqual([]);
    expect(trellis(bean, ...walls.slice(1), pl(FLOOR, walls[0].x, walls[0].y))).toEqual([]);
  });

  it('map obstacles and water count as walls', () => {
    const bean = pl(BEAN, cx, cy);
    const [first, ...rest] = ring([[cx, cy]]);
    const i = first.y * map.width + first.x;
    const blocked: FarmMap = { ...map, hasBuildingsTile: Array.from(map.hasBuildingsTile, (v, j) => (j === i ? 1 : v)) };
    expect(planWarnings(ctxOf(blocked, [...base, bean, ...rest])).filter((w) => w.kind === 'trellisNoPath')).toHaveLength(1);
    const wet: FarmMap = { ...map, props: { ...map.props, Back: { ...map.props.Back, [i]: { tile: { Water: 'T' } } } } };
    expect(planWarnings(ctxOf(wet, [...base, bean, ...rest])).filter((w) => w.kind === 'trellisNoPath')).toHaveLength(1);
  });

  it('non-trellis crops are never warned', () => {
    expect(trellis(pl(PARSNIP, cx, cy), ...ring([[cx, cy]]))).toEqual([]);
  });
});
