import { describe, it, expect } from 'vitest';
import { canPlace } from '../../../src/stardew/rules/place';
import { replacedBy } from '../../../src/stardew/rules/replace';
import { ctxOf, defaults, findOpenArea, loadFarm, pl } from './helpers';

const map = loadFarm('standard');
const base = defaults(map);
const { x: X, y: Y } = findOpenArea(map, 12);
const OK = { ok: true, badTiles: [] };
const FLOOR = '(FL)0';
const at = (...extra: ReturnType<typeof pl>[]) => ctxOf(map, [...base, ...extra]);
const sorted = (a: string[]) => [...a].sort();

describe('replacedBy: buildings (buildStructure removes terrain features under the footprint)', () => {
  it('a new Barn removes tilled soil and grass, keeps flooring (AllowsFlooringUnderneath) and a rug (furniture)', () => {
    const dirt = pl('hoedirt', X, Y), grass = pl('(O)297', X + 1, Y), floor = pl(FLOOR, X + 2, Y), rug = pl('(F)SixPackRings', X + 3, Y);
    const outside = pl('hoedirt', X + 7, Y);
    const ctx = at(dirt, grass, floor, rug, outside);
    expect(canPlace(ctx, '(BLD)Barn', X, Y)).toEqual(OK);
    expect(sorted(replacedBy(ctx, '(BLD)Barn', X, Y))).toEqual(sorted([dirt.uid, grass.uid]));
  });

  it('a new Well also removes the flooring under it (AllowsFlooringUnderneath false)', () => {
    const floor = pl(FLOOR, X + 1, Y + 1), dirt = pl('hoedirt', X, Y);
    const ctx = at(floor, dirt);
    expect(canPlace(ctx, '(BLD)Well', X, Y)).toEqual(OK);
    expect(sorted(replacedBy(ctx, '(BLD)Well', X, Y))).toEqual(sorted([floor.uid, dirt.uid]));
  });

  it('moving a Barn clears the new footprint only', () => {
    const barn = pl('(BLD)Barn', X, Y);
    const under = pl('hoedirt', X + 7, Y + 1), old = pl(FLOOR, X, Y + 1);
    const ctx = at(barn, under, old);
    expect(canPlace(ctx, '(BLD)Barn', X + 1, Y, { ignoreUid: barn.uid })).toEqual(OK);
    expect(replacedBy(ctx, '(BLD)Barn', X + 1, Y, { ignoreUid: barn.uid })).toEqual([under.uid]);
  });

  it('a move also clears AdditionalPlacementTiles (performActionOnBuildingPlacement); construction does not', () => {
    const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
    const dirt = pl('hoedirt', fh.x + 9, fh.y + 4); // Farmhouse placement tile (9,4), not OnlyNeedsToBePassable
    const ctx = at(dirt);
    expect(replacedBy(ctx, fh.itemId, fh.x, fh.y, { ignoreUid: fh.uid })).toEqual([dirt.uid]);
    const fresh = ctxOf(map, [...base.filter((p) => p !== fh), dirt]);
    expect(replacedBy(fresh, fh.itemId, fh.x, fh.y)).toEqual([]);
  });

  it('OnlyNeedsToBePassable placement tiles keep passable terrain features (Greenhouse entrance)', () => {
    const gh = base.find((p) => p.itemId === '(BLD)Greenhouse')!;
    const dirt = pl('hoedirt', gh.x + 2, gh.y + 6);
    expect(replacedBy(at(dirt), gh.itemId, gh.x, gh.y, { ignoreUid: gh.uid })).toEqual([]);
  });
});

describe('replacedBy: items', () => {
  it('a wild tree planted on tilled soil replaces the HoeDirt; on open ground nothing', () => {
    const dirt = pl('hoedirt', X, Y);
    expect(canPlace(at(dirt), 'tree:1', X, Y)).toEqual(OK);
    expect(replacedBy(at(dirt), 'tree:1', X, Y)).toEqual([dirt.uid]);
    expect(replacedBy(at(), 'tree:1', X, Y)).toEqual([]);
  });

  it('nothing else replaces: a crop, sprinkler, fence or chair on tilled soil keeps it', () => {
    const dirt = pl('hoedirt', X, Y);
    for (const id of ['crop:472', '(O)645', 'fence:322', '(F)0']) {
      expect([id, canPlace(at(dirt), id, X, Y)]).toEqual([id, OK]);
      expect([id, replacedBy(at(dirt), id, X, Y)]).toEqual([id, []]);
    }
  });

  it('unknown item → throws', () => {
    expect(() => replacedBy(at(), 'nope', X, Y)).toThrow();
  });
});
