import { describe, it, expect } from 'vitest';
import type { FarmMap } from '../../../src/stardew/data/types';
import { canPlace } from '../../../src/stardew/rules/place';
import { planWarnings } from '../../../src/stardew/rules/warnings';
import { catalog, ctxOf, defaults, findOpenArea, item, key, loadFarm, pl, withBack } from './helpers';

const map = loadFarm('standard');
const base = defaults(map);
const { x: X, y: Y } = findOpenArea(map, 12);
const OK = { ok: true, badTiles: [] };
const FLOOR = '(FL)0';
const SPRINKLER = '(O)645';
const CHEST = '(BC)130';
const TORCH = '(O)93';
const OAK = 'tree:1';
const MOSSY = 'tree:10';
const APPLE = catalog.items.find((i) => i.kind === 'fruitTree')!.id;
const PARSNIP = 'crop:472';
const GRAPE = 'crop:301'; // trellis
const RUG = '(F)SixPackRings'; // furniture type rug (passable)
const CHAIR = '(F)0';
const at = (...extra: ReturnType<typeof pl>[]) => ctxOf(map, [...base, ...extra]);

describe('fixtures', () => {
  it('ids used here are in the catalog', () => {
    for (const id of [FLOOR, SPRINKLER, CHEST, TORCH, OAK, MOSSY, APPLE, PARSNIP, GRAPE, RUG, CHAIR, 'hoedirt', 'fence:322', '(BC)105', '(O)710', 'bush:tea', '(O)297']) item(id);
    expect(item(RUG).meta?.furnitureType).toBe('rug');
    expect(item(GRAPE).meta?.trellis).toBe(true);
  });
});

describe('tilled soil (GameLocation.makeHoeDirt)', () => {
  it('on a Diggable tile → ok; without Diggable → notDiggable', () => {
    expect(canPlace(at(), 'hoedirt', X, Y)).toEqual(OK);
    const plain = withBack(map, [[X, Y, { index: { Type: 'Grass' } }]]);
    expect(canPlace(ctxOf(plain, base), 'hoedirt', X, Y)).toEqual({ ok: false, reason: 'notDiggable', badTiles: [[X, Y]] });
  });
  it('off the map → outOfBounds', () => {
    expect(canPlace(at(), 'hoedirt', -1, 0)).toEqual({ ok: false, reason: 'outOfBounds', badTiles: [[-1, 0]] });
  });
  it('blocked by anything on the tile, even passable flooring, a torch or a rug', () => {
    for (const id of [FLOOR, TORCH, RUG, CHEST, OAK, '(O)297']) {
      expect([id, canPlace(at(pl(id, X, Y)), 'hoedirt', X, Y)]).toEqual([id, { ok: false, reason: 'occupied', badTiles: [[X, Y]] }]);
    }
  });
});

describe('crops (Object.canBePlacedHere, category -74)', () => {
  it('without tilled soil → needsHoeDirt; on tilled soil → ok (trellis too)', () => {
    expect(canPlace(at(), PARSNIP, X, Y)).toEqual({ ok: false, reason: 'needsHoeDirt', badTiles: [[X, Y]] });
    expect(canPlace(at(pl(FLOOR, X, Y)), PARSNIP, X, Y)).toEqual({ ok: false, reason: 'needsHoeDirt', badTiles: [[X, Y]] });
    expect(canPlace(at(pl('hoedirt', X, Y)), PARSNIP, X, Y)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', X, Y)), GRAPE, X, Y)).toEqual(OK);
  });
  it('a second crop, or any object (even a torch) on the soil → occupied', () => {
    for (const extra of [pl(PARSNIP, X, Y), pl(TORCH, X, Y), pl(SPRINKLER, X, Y)]) {
      expect(canPlace(at(pl('hoedirt', X, Y), extra), PARSNIP, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
    }
  });
  it('moving a crop onto its own tile (ignoreUid) is ok', () => {
    const c = pl(PARSNIP, X, Y);
    expect(canPlace(at(pl('hoedirt', X, Y), c), PARSNIP, X, Y, { ignoreUid: c.uid })).toEqual(OK);
  });
});

describe('objects, fences, flooring and their layers', () => {
  it('a sprinkler on flooring or tilled soil → ok; on a crop → occupied', () => {
    expect(canPlace(at(pl(FLOOR, X, Y)), SPRINKLER, X, Y)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', X, Y)), SPRINKLER, X, Y)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', X, Y), pl(PARSNIP, X, Y)), SPRINKLER, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
  });
  it('flooring on flooring / tilled soil / grass → occupied (placementAction: terrainFeatures.ContainsKey)', () => {
    for (const id of [FLOOR, 'hoedirt', '(O)297']) {
      expect([id, canPlace(at(pl(id, X, Y)), FLOOR, X, Y)]).toEqual([id, { ok: false, reason: 'occupied', badTiles: [[X, Y]] }]);
    }
  });
  it('a fence on tilled soil or flooring → ok (passable terrain features are ignored); on an object → occupied', () => {
    expect(canPlace(at(pl('hoedirt', X, Y)), 'fence:322', X, Y)).toEqual(OK);
    expect(canPlace(at(pl(FLOOR, X, Y)), 'fence:322', X, Y)).toEqual(OK);
    expect(canPlace(at(pl(TORCH, X, Y)), 'fence:322', X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
  });
  it('objects on water → water', () => {
    const wet = withBack(map, [[X, Y, { index: { Water: 'T', Diggable: 'T' } }]]);
    expect(canPlace(ctxOf(wet, base), CHEST, X, Y)).toEqual({ ok: false, reason: 'water', badTiles: [[X, Y]] });
  });
  it('grass starter: placementAction refuses any terrain feature; objects may stand on grass', () => {
    expect(canPlace(at(), '(O)297', X, Y)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', X, Y)), '(O)297', X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
    expect(canPlace(at(pl('(O)297', X, Y)), CHEST, X, Y)).toEqual(OK);
  });
  it('NoSprinklers T → noSprinklersHere for sprinklers only', () => {
    const dry = withBack(map, [[X, Y, { index: { Diggable: 'T', Type: 'Dirt', NoSprinklers: 'T' } }]]);
    expect(canPlace(ctxOf(dry, base), SPRINKLER, X, Y)).toEqual({ ok: false, reason: 'noSprinklersHere', badTiles: [[X, Y]] });
    expect(canPlace(ctxOf(dry, base), CHEST, X, Y)).toEqual(OK);
  });
});

describe('buildings and AllowsFlooringUnderneath (CanItemBePlacedHere)', () => {
  const barn = pl('(BLD)Barn', X, Y);
  const well = pl('(BLD)Well', X + 8, Y);
  it('flooring may go under a Barn (Buildings mask dropped for floor items) but not under the Well', () => {
    expect(canPlace(at(barn), FLOOR, X + 2, Y + 1)).toEqual(OK);
    expect(canPlace(at(well), FLOOR, X + 9, Y + 1)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X + 9, Y + 1]] });
  });
  it('a torch (passable, Buildings mask kept) or a chest on a Barn tile → occupied', () => {
    expect(canPlace(at(barn), TORCH, X + 2, Y + 1)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X + 2, Y + 1]] });
    expect(canPlace(at(barn), CHEST, X + 2, Y + 1)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X + 2, Y + 1]] });
  });
});

describe('fruit trees (Object.canBePlacedHere sapling branch + placementAction)', () => {
  const tx = X + 5, ty = Y + 5;
  it('alone on open ground → ok', () => {
    expect(canPlace(at(), APPLE, tx, ty)).toEqual(OK);
  });
  it('a fruit tree or a wild tree within 2 tiles → tooCloseToTree, badTiles = that tree', () => {
    for (const id of [APPLE, OAK]) {
      expect([id, canPlace(at(pl(id, tx + 2, ty - 2)), APPLE, tx, ty)]).toEqual([id, { ok: false, reason: 'tooCloseToTree', badTiles: [[tx + 2, ty - 2]] }]);
      expect([id, canPlace(at(pl(id, tx + 3, ty)), APPLE, tx, ty)]).toEqual([id, OK]);
    }
  });
  it('game wins over the brief: an object in the 3x3 is refused (IsGrowthBlocked in canBePlacedHere) → growthBlocked', () => {
    expect(canPlace(at(pl(CHEST, tx + 1, ty + 1)), APPLE, tx, ty)).toEqual({ ok: false, reason: 'growthBlocked', badTiles: [[tx + 1, ty + 1]] });
  });
  it('3x3 neighbours: tilled soil and grass are fine; flooring, crops, rugs, buildings block', () => {
    expect(canPlace(at(pl('hoedirt', tx - 1, ty), pl('(O)297', tx + 1, ty)), APPLE, tx, ty)).toEqual(OK);
    for (const extra of [[pl(FLOOR, tx - 1, ty)], [pl('hoedirt', tx - 1, ty), pl(PARSNIP, tx - 1, ty)], [pl(RUG, tx - 1, ty)]]) {
      expect(canPlace(at(...extra), APPLE, tx, ty)).toEqual({ ok: false, reason: 'growthBlocked', badTiles: [[tx - 1, ty]] });
    }
    const r = canPlace(at(pl('(BLD)Shipping Bin', tx + 1, ty + 1)), APPLE, tx, ty);
    expect(r).toEqual({ ok: false, reason: 'growthBlocked', badTiles: [[tx + 1, ty + 1]] });
  });
  it('on tilled soil → occupied (canBePlacedHere returns false when HoeDirt is present)', () => {
    expect(canPlace(at(pl('hoedirt', tx, ty)), APPLE, tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
  });
  it('an object placed after the tree is allowed, and planWarnings reports fruitTreeBlocked', () => {
    const tree = pl(APPLE, tx, ty);
    expect(canPlace(at(tree), CHEST, tx + 1, ty)).toEqual(OK);
    expect(planWarnings(at(tree, pl(CHEST, tx + 1, ty)))).toContainEqual({ kind: 'fruitTreeBlocked', uid: tree.uid });
    expect(planWarnings(at(tree)).filter((w) => w.kind === 'fruitTreeBlocked')).toEqual([]);
  });
  it('terrain rule: non-Diggable tile needs Type Grass/Dirt (no NoSpawn Tree) or Stone, or CanPlantTrees T', () => {
    const edit = (s: Record<string, string>) => ctxOf(withBack(map, [[tx, ty, { index: s }]]), base);
    expect(canPlace(edit({ Type: 'Grass' }), APPLE, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ Type: 'Stone' }), APPLE, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ Type: 'Wood' }), APPLE, tx, ty)).toEqual({ ok: false, reason: 'cannotPlantHere', badTiles: [[tx, ty]] });
    expect(canPlace(edit({ Type: 'Grass', NoSpawn: 'Tree' }), APPLE, tx, ty)).toEqual({ ok: false, reason: 'cannotPlantHere', badTiles: [[tx, ty]] });
    expect(canPlace(edit({ Type: 'Wood', CanPlantTrees: 'T', NoSpawn: 'All' }), APPLE, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ Diggable: 'T', NoSpawn: 'All' }), APPLE, tx, ty)).toEqual(OK);
  });
});

describe('wild trees (Object.canPlaceWildTreeSeed)', () => {
  const tx = X + 5, ty = Y + 5;
  it('ok next to anything that leaves its tile free; on tilled soil too (placementAction replaces the HoeDirt)', () => {
    expect(canPlace(at(pl(OAK, tx + 1, ty), pl(APPLE, tx, ty + 2)), OAK, tx, ty)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', tx, ty)), OAK, tx, ty)).toEqual(OK);
  });
  it('on flooring, grass or a crop → occupied', () => {
    expect(canPlace(at(pl(FLOOR, tx, ty)), OAK, tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
    expect(canPlace(at(pl('(O)297', tx, ty)), OAK, tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
    expect(canPlace(at(pl('hoedirt', tx, ty), pl(PARSNIP, tx, ty)), OAK, tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
  });
  it('NoSpawn: tile-instance value always denies; tileset value denies unless CanPlantTrees T', () => {
    const edit = (s: { tile?: Record<string, string>; index?: Record<string, string> }) => ctxOf(withBack(map, [[tx, ty, s]]), base);
    const deny = { ok: false, reason: 'cannotPlantHere', badTiles: [[tx, ty]] };
    expect(canPlace(edit({ tile: { NoSpawn: 'Tree' }, index: { Diggable: 'T', CanPlantTrees: 'T' } }), OAK, tx, ty)).toEqual(deny);
    expect(canPlace(edit({ index: { Diggable: 'T', NoSpawn: 'Tree' } }), OAK, tx, ty)).toEqual(deny);
    expect(canPlace(edit({ index: { Diggable: 'T', NoSpawn: 'Tree', CanPlantTrees: 'T' } }), OAK, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ index: { Diggable: 'T', NoSpawn: 'Grass' } }), OAK, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ index: { Diggable: 'T', NoSpawn: 'false' } }), OAK, tx, ty)).toEqual(OK);
    expect(canPlace(edit({ index: { Diggable: 'T', NoSpawn: 'True' } }), OAK, tx, ty)).toEqual(deny);
  });
  it('any building tile (IsNoSpawnTile → getBuildingAt) → occupied, even a passable one under flooring rules', () => {
    expect(canPlace(at(pl('(BLD)Barn', tx, ty)), OAK, tx + 1, ty + 1).reason).toBe('occupied');
  });
  it('two wild trees in each other’s 3x3 → treeGrowthBlocked warnings for both (Tree.IsGrowthBlockedByNearbyTree)', () => {
    const a = pl(OAK, tx, ty), b = pl(OAK, tx + 1, ty + 1), c = pl(OAK, tx + 4, ty);
    const ws = planWarnings(at(a, b, c)).filter((w) => w.kind === 'treeGrowthBlocked');
    expect(ws).toEqual([{ kind: 'treeGrowthBlocked', uid: a.uid }, { kind: 'treeGrowthBlocked', uid: b.uid }]);
  });
});

describe('tea bush and tappers', () => {
  const tx = X + 5, ty = Y + 5;
  it('tea sapling: ok on open ground, refused on tilled soil; no tree-distance rule', () => {
    expect(canPlace(at(pl(OAK, tx + 1, ty)), 'bush:tea', tx, ty)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', tx, ty)), 'bush:tea', tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
  });
  it('tapper: needs a tappable wild tree on the tile (Mossy, drawn as type 10, has no TapItems)', () => {
    expect(canPlace(at(pl(OAK, tx, ty)), '(BC)105', tx, ty)).toEqual(OK);
    expect(canPlace(at(), '(BC)105', tx, ty)).toEqual({ ok: false, reason: 'needsTree', badTiles: [[tx, ty]] });
    expect(canPlace(at(pl(MOSSY, tx, ty)), '(BC)105', tx, ty)).toEqual({ ok: false, reason: 'needsTree', badTiles: [[tx, ty]] });
    expect(canPlace(at(pl(APPLE, tx, ty)), '(BC)105', tx, ty)).toEqual({ ok: false, reason: 'needsTree', badTiles: [[tx, ty]] });
    expect(canPlace(at(pl(OAK, tx, ty), pl('(BC)105', tx, ty)), '(BC)264', tx, ty)).toEqual({ ok: false, reason: 'occupied', badTiles: [[tx, ty]] });
  });
});

describe('crab pot (CrabPot.IsValidCrabPotLocationTile)', () => {
  it('needs water with water on both sides along one axis', () => {
    const W = { index: { Water: 'T' } };
    const lake: FarmMap = withBack(map, [[X, Y, W], [X + 1, Y, W], [X - 1, Y, W], [X + 5, Y, W], [X + 5, Y + 1, W]]);
    expect(canPlace(ctxOf(lake, base), '(O)710', X, Y)).toEqual(OK);
    expect(canPlace(ctxOf(lake, base), '(O)710', X + 5, Y)).toEqual({ ok: false, reason: 'needsWater', badTiles: [[X + 5, Y]] });
    expect(canPlace(ctxOf(lake, base), '(O)710', X + 3, Y)).toEqual({ ok: false, reason: 'needsWater', badTiles: [[X + 3, Y]] });
  });
});

describe('outdoor furniture (Furniture.canBePlacedHere)', () => {
  it('on a NoFurniture tile → noFurnitureHere, even a passable rug (GetAdditionalFurniturePlacementStatus)', () => {
    const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
    const t: [number, number] = [fh.x + 5, fh.y + 5]; // Farmhouse stairs: NoFurniture t
    for (const id of [CHAIR, RUG]) {
      expect([id, canPlace(at(), id, ...t)]).toEqual([id, { ok: false, reason: 'noFurnitureHere', badTiles: [t] }]);
    }
  });
  it('on tilled soil or flooring → ok; on a crop or a solid object → occupied', () => {
    expect(canPlace(at(pl('hoedirt', X, Y)), CHAIR, X, Y)).toEqual(OK);
    expect(canPlace(at(pl(FLOOR, X, Y)), CHAIR, X, Y)).toEqual(OK);
    expect(canPlace(at(pl('hoedirt', X, Y), pl(PARSNIP, X, Y)), CHAIR, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
    expect(canPlace(at(pl(CHEST, X, Y)), CHAIR, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
  });
  it('rugs: furniture and objects may go on a rug, a rug on a torch; a rug on a rug or a chair on a torch → occupied', () => {
    expect(canPlace(at(pl(RUG, X, Y)), CHAIR, X, Y)).toEqual(OK);
    expect(canPlace(at(pl(RUG, X, Y)), CHEST, X, Y)).toEqual(OK);
    expect(canPlace(at(pl(TORCH, X, Y)), RUG, X, Y)).toEqual(OK);
    expect(canPlace(at(pl(RUG, X, Y)), RUG, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
    expect(canPlace(at(pl(TORCH, X, Y)), CHAIR, X, Y)).toEqual({ ok: false, reason: 'occupied', badTiles: [[X, Y]] });
  });
  it('a map Buildings-layer tile → mapObstacle, even when passable', () => {
    const i = Y * map.width + X;
    const m: FarmMap = { ...map, hasBuildingsTile: Array.from(map.hasBuildingsTile, (v, j) => (j === i ? 1 : v)),
      props: { ...map.props, Buildings: { ...map.props.Buildings, [i]: { index: { Passable: 'T' } } } } };
    expect(canPlace(ctxOf(m, base), RUG, X, Y)).toEqual({ ok: false, reason: 'mapObstacle', badTiles: [[X, Y]] });
  });
  it('multi-tile furniture reports each bad tile', () => {
    const table = catalog.items.find((i) => i.kind === 'furniture' && i.footprint.w === 2 && i.footprint.h === 2)!;
    const r = canPlace(at(pl(CHEST, X + 1, Y + 1)), table.id, X, Y);
    expect(r).toEqual({ ok: false, reason: 'occupied', badTiles: [[X + 1, Y + 1]] });
  });
});

describe('reason aggregation', () => {
  it('every failing tile is listed; reason follows PRIORITY', () => {
    const table = catalog.items.find((i) => i.kind === 'furniture' && i.footprint.w === 2 && i.footprint.h === 2)!;
    const wet = withBack(map, [[X + 1, Y, { index: { Water: 'T' } }]]);
    const r = canPlace(ctxOf(wet, [...base, pl(CHEST, X, Y + 1)]), table.id, X, Y);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('water');
    expect(r.badTiles.map(key).sort()).toEqual([key([X + 1, Y]), key([X, Y + 1])].sort());
  });
});
