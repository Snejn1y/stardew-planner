import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import type { Catalog, CatalogItem, FarmMap, FarmTypeId, TilePropSources } from '../../../src/stardew/data/types';
import { indexPlan, newPlan, type Placement, type Plan } from '../../../src/stardew/plan/model';
import { canPlace, type RuleContext } from '../../../src/stardew/rules/place';
import { isBuildableTile, isDiggable, isTilePlaceable } from '../../../src/stardew/rules/tiles';
import { tileProp, makeWorld } from '../../../src/stardew/rules/world';

const catalog: Catalog = JSON.parse(readFileSync('public/game-data/stardew/catalog.json', 'utf8'));
const loadFarm = (id: FarmTypeId): FarmMap => JSON.parse(readFileSync(`public/game-data/stardew/farms/${id}.json`, 'utf8'));
const FARMS: FarmTypeId[] = ['standard', 'riverland', 'forest', 'hilltop', 'wilderness', 'fourcorners', 'beach', 'meadowlands'];
const item = (id: string): CatalogItem => catalog.items.find((i) => i.id === id)!;

let n = 0;
const pl = (itemId: string, x: number, y: number): Placement => ({ uid: `t${n++}`, itemId, x, y });
const ctxOf = (map: FarmMap, placements: Placement[]): RuleContext => {
  const plan: Plan = { version: 1, name: 't', farm: map.id, season: 'spring', placements };
  return { map, catalog, plan, index: indexPlan(plan, catalog) };
};
const defaults = (map: FarmMap): Placement[] => newPlan(map.id, map, catalog, () => `d${n++}`).placements;
const key = ([x, y]: [number, number]) => `${x},${y}`;
const rectTiles = (x: number, y: number, w: number, h: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push([x + dx, y + dy]);
  return out;
};
const isWater = (map: FarmMap, x: number, y: number) => !!map.props.Back[y * map.width + x] &&
  (map.props.Back[y * map.width + x].tile?.Water !== undefined || map.props.Back[y * map.width + x].index?.Water !== undefined);

/** Map with some Back properties replaced (tests of exact property semantics). */
function withBack(map: FarmMap, edits: [number, number, TilePropSources][]): FarmMap {
  const Back = { ...map.props.Back };
  for (const [x, y, s] of edits) Back[y * map.width + x] = s;
  return { ...map, props: { ...map.props, Back } };
}

const BARN = '(BLD)Barn'; // 7x4, human door (1,3) → door tile (1,4)

/** Tiles covered (footprint or collision) by the farm's default buildings, plus a margin around the greenhouse (its tile-property override area). */
function defaultTaken(map: FarmMap): Set<string> {
  const s = new Set<string>();
  for (const b of map.defaultBuildings) {
    const it = item(`(BLD)${b.typeId}`);
    const m = b.typeId === 'Greenhouse' ? 3 : 1;
    for (const t of rectTiles(b.x - m, b.y - m, it.footprint.w + 2 * m, it.footprint.h + 2 * m)) s.add(key(t));
  }
  return s;
}

/** A Barn spot (and its +1 neighbour) whose footprint and door tile are all map-buildable and far from default buildings. */
function findBarnSpot(map: FarmMap): { x: number; y: number } {
  const taken = defaultTaken(map);
  for (let y = 0; y < map.height - 5; y++) {
    for (let x = 0; x < map.width - 8; x++) {
      const tiles = [...rectTiles(x, y, 8, 4), [x + 1, y + 4], [x + 2, y + 4]] as [number, number][];
      if (tiles.every(([tx, ty]) => isBuildableTile(map, tx, ty) && !taken.has(key([tx, ty])))) return { x, y };
    }
  }
  throw new Error(`no barn spot on ${map.id}`);
}

describe('tile predicates (synthetic map)', () => {
  // 8x1 map: every tile has a Back tile; one Buildings tile at x=5 (passable), x=6 (not passable), x=7 (Shadow).
  const props: FarmMap['props'] = {
    Back: {
      0: { index: { Buildable: 'T' } },
      1: { index: { Buildable: 'true', Diggable: 'T' }, tile: { Buildable: 'f' } }, // instance value wins → 'f'
      2: { index: { Diggable: 'T' } },
      3: { index: { Type: 'Grass' } },
      4: { index: { Water: 'T', Buildable: 'T' } },
      5: { index: { Buildable: 'TRUE' } },
      6: { index: { Buildable: 't' } },
      7: { index: { Buildable: 'True', Passable: 'T' } },
    },
    Buildings: { 5: { index: { Passable: 'T' } }, 6: { tile: { Passable: 'T' } } },
  };
  const map = {
    id: 'standard', width: 9, height: 1, hasBack: [1, 1, 1, 1, 1, 1, 1, 1, 0], hasBuildingsTile: [0, 0, 0, 0, 0, 1, 1, 0, 0],
    props, buildableRect: null, defaultBuildings: [], permanentBushes: [], backgrounds: {},
  } as unknown as FarmMap;

  it('isBuildableTile: Buildable t/true (any case) or Diggable without Buildable f', () => {
    expect(isBuildableTile(map, 0, 0)).toBe(true);
    expect(isBuildableTile(map, 1, 0)).toBe(false); // Buildable f blocks the Diggable fallback
    expect(isBuildableTile(map, 2, 0)).toBe(true);
    expect(isBuildableTile(map, 3, 0)).toBe(false);
    expect(isBuildableTile(map, 4, 0)).toBe(false); // water
  });
  it('isTilePassable reads tileset Passable only; Buildings tile blocks unless tileset Passable/Shadow', () => {
    expect(isBuildableTile(map, 5, 0)).toBe(true);  // Buildings tile with tileset Passable
    expect(isBuildableTile(map, 6, 0)).toBe(false); // instance Passable does not count
    expect(isBuildableTile(map, 7, 0)).toBe(false); // Back tileset Passable blocks
  });
  it('no Back tile / off map → not placeable', () => {
    expect(isBuildableTile(map, 8, 0)).toBe(false);
    expect(isTilePlaceable(map, 8, 0, false)).toBe(false);
    expect(isBuildableTile(map, -1, 0)).toBe(false);
    expect(isBuildableTile(map, 9, 0)).toBe(false);
  });
  it('isTilePlaceable: water never; NoFurniture blocks non-passable items, total blocks all', () => {
    const nf = { ...map, props: { ...props, Back: { ...props.Back, 0: { tile: { NoFurniture: 'T' } }, 1: { tile: { NoFurniture: 'total' } } } } } as FarmMap;
    expect(isTilePlaceable(map, 4, 0, true)).toBe(false);
    expect(isTilePlaceable(nf, 0, 0, false)).toBe(false);
    expect(isTilePlaceable(nf, 0, 0, true)).toBe(true);
    expect(isTilePlaceable(nf, 1, 0, true)).toBe(false);
    expect(isTilePlaceable(map, 3, 0, false)).toBe(true);
  });
  it('isDiggable: any Diggable value on Back, on a passable tile with no bush (makeHoeDirt)', () => {
    expect(isDiggable(map, 2, 0)).toBe(true);
    expect(isDiggable(map, 1, 0)).toBe(true);
    expect(isDiggable(map, 0, 0)).toBe(false);
    const dig = (extra: Partial<FarmMap>) => ({ ...map, ...extra }) as FarmMap;
    expect(isDiggable(dig({ hasBuildingsTile: [0, 0, 1, 0, 0, 0, 0, 0, 0] }), 2, 0)).toBe(false);
    expect(isDiggable(dig({ permanentBushes: [{ x: 1, y: 0, size: 1 }] }), 2, 0)).toBe(false);
    const back = dig({ props: { ...props, Back: { ...props.Back, 2: { index: { Diggable: 'T', Passable: 'T' } } } } });
    expect(isDiggable(back, 2, 0)).toBe(false);
  });
  it('isDiggable on real data: standard (39,1..3) are Diggable but under Buildings-layer tiles', () => {
    const std = loadFarm('standard');
    for (const y of [1, 2, 3]) {
      expect(std.props.Back[y * std.width + 39]?.index?.Diggable).toBe('T');
      expect(isDiggable(std, 39, y)).toBe(false);
    }
  });
  it('buildableRect limits isBuildableTile', () => {
    const r = { ...map, buildableRect: { x: 1, y: 0, w: 2, h: 1 } } as FarmMap;
    expect(isBuildableTile(r, 0, 0)).toBe(false);
    expect(isBuildableTile(r, 2, 0)).toBe(true);
  });
});

describe('permanent bushes (real data)', () => {
  it('a Barn over a permanent bush on otherwise buildable tiles → mapObstacle with exactly the bush tiles', () => {
    const sizes: number[] = [];
    for (const farm of FARMS) {
      const map = loadFarm(farm);
      const noBush: FarmMap = { ...map, permanentBushes: [] };
      const taken = defaultTaken(map);
      const base = defaults(map);
      for (const b of map.permanentBushes) {
        const bw = b.size === 2 ? 3 : b.size === 1 || b.size === 4 ? 2 : 1;
        const bushTiles = rectTiles(b.x, b.y, bw, 1);
        const others = map.permanentBushes.filter((o) => o !== b);
        let done = false;
        for (let y = b.y - 3; y <= b.y && !done; y++) {
          for (let x = b.x + bw - 7; x <= b.x && !done; x++) {
            const tiles = [...rectTiles(x, y, 7, 4), [x + 1, y + 4] as [number, number]];
            const clear = tiles.every((t) => isBuildableTile(noBush, t[0], t[1]) && !taken.has(key(t))
              && !others.some((o) => t[1] === o.y && t[0] >= o.x && t[0] < o.x + 3));
            if (!clear) continue;
            done = true;
            sizes.push(b.size);
            expect([farm, b, canPlace(ctxOf(map, base), BARN, x, y)])
              .toEqual([farm, b, { ok: false, reason: 'mapObstacle', badTiles: bushTiles }]);
            expect(canPlace(ctxOf(noBush, base), BARN, x, y)).toEqual({ ok: true, badTiles: [] });
          }
        }
      }
    }
    expect(sizes.some((sz) => sz === 1 || sz === 2)).toBe(true);
  });
});

describe('Farmhouse move: path from the door to a warp (CarpenterMenu.ConfirmBuildingAccessibility)', () => {
  const map = loadFarm('standard');
  const base = defaults(map);
  const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
  const FH = '(BLD)Farmhouse';

  it('warps are exported from the map (FarmCave excluded by the rule, not the data)', () => {
    expect(map.warps).toContainEqual({ x: 80, y: 15, target: 'BusStop' });
    expect(map.warps).toContainEqual({ x: 34, y: 5, target: 'FarmCave' });
  });

  it('the default Farmhouse can be moved one tile left (path exists)', () => {
    expect(canPlace(ctxOf(map, base), FH, fh.x - 1, fh.y, { ignoreUid: fh.uid })).toEqual({ ok: true, badTiles: [] });
  });

  // The path starts below the door at (fh.x+5, fh.y+3), in the porch pocket; it only opens down through (fh.x+4..6, fh.y+5).
  const walls = () => [pl('(BLD)Shipping Bin', fh.x + 3, fh.y + 5), pl('(BLD)Shipping Bin', fh.x + 6, fh.y + 5), pl('(BLD)Shipping Bin', fh.x + 5, fh.y + 6)];

  it('walling the door off with buildings → noPathToExit at the door tile', () => {
    const ctx = ctxOf(map, [...base, ...walls()]);
    expect(canPlace(ctx, FH, fh.x, fh.y, { ignoreUid: fh.uid })).toEqual({ ok: false, reason: 'noPathToExit', badTiles: [[fh.x + 5, fh.y + 3]] });
    // A Farmhouse is never newly built (movableOnly), so the check only ever applies to moves.
    expect(canPlace(ctxOf(map, [...base.filter((p) => p !== fh), ...walls()]), FH, fh.x, fh.y).reason).toBe('moveOnly');
  });

  it('fences and objects do not count (VerifyTileAccessibility ignores them)', () => {
    const fences = [pl('fence:298', fh.x + 4, fh.y + 5), pl('fence:298', fh.x + 6, fh.y + 5), pl('(BC)130', fh.x + 5, fh.y + 6)];
    expect(canPlace(ctxOf(map, [...base, ...fences]), FH, fh.x, fh.y, { ignoreUid: fh.uid })).toEqual({ ok: true, badTiles: [] });
  });

  it('planted tea bushes and trees do not count: Object.placementAction adds them to terrainFeatures, and the check only reads largeTerrainFeatures', () => {
    const ring = (id: string) => [pl(id, fh.x + 4, fh.y + 5), pl(id, fh.x + 6, fh.y + 5), pl(id, fh.x + 5, fh.y + 6)];
    for (const id of ['bush:tea', 'tree:1', 'fruitTree:69']) {
      expect([id, canPlace(ctxOf(map, [...base, ...ring(id)]), FH, fh.x, fh.y, { ignoreUid: fh.uid })]).toEqual([id, { ok: true, badTiles: [] }]);
    }
  });

  it('map walls count: Buildings-layer tiles around the door → noPathToExit', () => {
    const ring = [[fh.x + 4, fh.y + 5], [fh.x + 6, fh.y + 5], [fh.x + 5, fh.y + 6]].map(([x, y]) => y * map.width + x);
    const walled: FarmMap = { ...map, hasBuildingsTile: Array.from(map.hasBuildingsTile, (v, i) => (ring.includes(i) ? 1 : v)) };
    expect(canPlace(ctxOf(walled, base), FH, fh.x, fh.y, { ignoreUid: fh.uid }))
      .toEqual({ ok: false, reason: 'noPathToExit', badTiles: [[fh.x + 5, fh.y + 3]] });
  });

  it('only FarmCave as an exit → noPathToExit', () => {
    const caveOnly: FarmMap = { ...map, warps: map.warps.filter((w) => w.target === 'FarmCave') };
    expect(canPlace(ctxOf(caveOnly, base), FH, fh.x, fh.y, { ignoreUid: fh.uid }).reason).toBe('noPathToExit');
  });
});

describe('move vs construction on real data', () => {
  it('Beach: the Farmhouse moved onto itself is ok (its porch tile (64,16) is not buildable); building it fresh is refused (moveOnly)', () => {
    const map = loadFarm('beach');
    const base = defaults(map);
    const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
    expect(canPlace(ctxOf(map, base), fh.itemId, fh.x, fh.y, { ignoreUid: fh.uid })).toEqual({ ok: true, badTiles: [] });
    const without = base.filter((p) => p !== fh);
    expect(canPlace(ctxOf(map, without), fh.itemId, fh.x, fh.y).reason).toBe('moveOnly');
  });
});

describe.each(FARMS)('building placement on %s', (farm) => {
  const map = loadFarm(farm);
  const base = defaults(map);
  const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
  const gh = base.find((p) => p.itemId === '(BLD)Greenhouse')!;
  const spot = findBarnSpot(map);

  it('every default building is valid at its default position when moved onto itself', () => {
    const ctx = ctxOf(map, base);
    for (const p of base) expect(canPlace(ctx, p.itemId, p.x, p.y, { ignoreUid: p.uid })).toEqual({ ok: true, badTiles: [] });
  });

  it('the default Farmhouse position is valid for (BLD)Farmhouse with ignoreUid of itself', () => {
    expect(canPlace(ctxOf(map, base), '(BLD)Farmhouse', fh.x, fh.y, { ignoreUid: fh.uid })).toEqual({ ok: true, badTiles: [] });
  });

  it('a Barn on a clear buildable spot is ok', () => {
    expect(canPlace(ctxOf(map, base), BARN, spot.x, spot.y)).toEqual({ ok: true, badTiles: [] });
  });

  it('a Barn over water → water, badTiles = its water tiles', () => {
    const taken = defaultTaken(map);
    let found: { x: number; y: number } | undefined;
    for (let y = 0; y <= map.height - 5 && !found; y++) {
      for (let x = 0; x <= map.width - 7 && !found; x++) {
        const tiles = rectTiles(x, y, 7, 4);
        if (tiles.some(([tx, ty]) => isWater(map, tx, ty)) && !tiles.some((t) => taken.has(key(t)))) found = { x, y };
      }
    }
    expect(found).toBeDefined();
    const r = canPlace(ctxOf(map, base), BARN, found!.x, found!.y);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('water');
    const water = rectTiles(found!.x, found!.y, 7, 4).filter(([tx, ty]) => isWater(map, tx, ty)).map(key);
    expect(water.length).toBeGreaterThan(0);
    const bad = new Set(r.badTiles.map(key));
    for (const w of water) expect(bad.has(w)).toBe(true);
  });

  it('a Barn partly off the map → outOfBounds (vanilla farms have no ValidBuildRect)', () => {
    expect(map.buildableRect).toBeNull();
    const r = canPlace(ctxOf(map, base), BARN, -3, spot.y);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('outOfBounds');
    // The off-map door tile (-2, y+4) passes: construction only needs it passable, and off-map tiles are null (passable).
    const bad = new Set(r.badTiles.map(key));
    for (const t of rectTiles(-3, spot.y, 3, 4)) expect(bad.has(key(t))).toBe(true);
    expect(bad.has(key([-2, spot.y + 4]))).toBe(false);
  });

  it('a Barn partly outside buildableRect → notBuildable, badTiles = the tiles outside', () => {
    const rmap: FarmMap = { ...map, buildableRect: { x: spot.x + 2, y: 0, w: map.width, h: map.height } };
    const r = canPlace(ctxOf(rmap, base), BARN, spot.x, spot.y);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('notBuildable');
    // The human door tile (x+1, y+4) is outside the rect too.
    expect(r.badTiles.map(key).sort()).toEqual([...rectTiles(spot.x, spot.y, 2, 4), [spot.x + 1, spot.y + 4] as [number, number]].map(key).sort());
  });

  it('a Barn overlapping the Greenhouse → occupied', () => {
    const r = canPlace(ctxOf(map, base), BARN, gh.x + 1, gh.y + 1);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('occupied');
    const bad = new Set(r.badTiles.map(key));
    expect(bad.has(key([gh.x + 1, gh.y + 1]))).toBe(true);
  });

  it('Review Focus 4: moving a Barn one tile right with ignoreUid of itself → ok; without → occupied', () => {
    const barn = pl(BARN, spot.x, spot.y);
    const ctx = ctxOf(map, [...base, barn]);
    expect(canPlace(ctx, BARN, spot.x + 1, spot.y, { ignoreUid: barn.uid })).toEqual({ ok: true, badTiles: [] });
    const r = canPlace(ctx, BARN, spot.x + 1, spot.y);
    expect(r.reason).toBe('occupied');
  });

  it('a Barn over flooring / tilled soil / grass / a rug is ok (passable terrain features and furniture are ignored)', () => {
    const floor = catalog.items.find((i) => i.kind === 'flooring')!.id;
    const tiles = rectTiles(spot.x, spot.y, 7, 4);
    const ground = tiles.map(([x, y], i) => pl(i % 2 ? floor : 'hoedirt', x, y));
    const extras = [pl('(O)297', spot.x, spot.y), pl('(F)SixPackRings', spot.x + 1, spot.y)];
    expect(canPlace(ctxOf(map, [...base, ...ground, ...extras]), BARN, spot.x, spot.y)).toEqual({ ok: true, badTiles: [] });
  });

  it('a Barn over a crop, an object (even a passable torch), a fence, a tree or solid furniture → occupied', () => {
    const blockers = ['crop:472', '(BC)130', '(O)93', 'fence:298', 'tree:1', 'fruitTree:69', 'bush:tea', '(F)0'];
    for (const id of blockers) {
      expect(item(id)).toBeDefined();
      const r = canPlace(ctxOf(map, [...base, pl(id, spot.x + 3, spot.y + 1)]), BARN, spot.x, spot.y);
      expect([id, r]).toEqual([id, { ok: false, reason: 'occupied', badTiles: [[spot.x + 3, spot.y + 1]] }]);
    }
  });

  it('door tile: new construction needs it passable (torch ok); a move needs it buildable or a path', () => {
    const door: [number, number] = [spot.x + 1, spot.y + 4];
    const torch = pl('(O)93', ...door);
    expect(canPlace(ctxOf(map, [...base, torch]), BARN, spot.x, spot.y)).toEqual({ ok: true, badTiles: [] });
    const chest = pl('(BC)130', ...door);
    expect(canPlace(ctxOf(map, [...base, chest]), BARN, spot.x, spot.y)).toEqual({ ok: false, reason: 'occupied', badTiles: [door] });

    const barn = pl(BARN, spot.x - 20, spot.y); // position irrelevant: the moved barn is ignored
    const moveCtx = (extra: Placement[]) => ctxOf(map, [...base, barn, ...extra]);
    expect(canPlace(moveCtx([torch]), BARN, spot.x, spot.y, { ignoreUid: barn.uid }))
      .toEqual({ ok: false, reason: 'occupied', badTiles: [door] });
    const floor = pl(catalog.items.find((i) => i.kind === 'flooring')!.id, ...door);
    expect(canPlace(moveCtx([floor, torch]), BARN, spot.x, spot.y, { ignoreUid: barn.uid })).toEqual({ ok: true, badTiles: [] });
  });

  it('move: tiles under the moved building’s current footprint are not re-checked (buildStructure skips them)', () => {
    const barn = pl(BARN, spot.x, spot.y);
    const wet = withBack(map, [[spot.x + 3, spot.y + 1, { index: { Water: 'T' } }]]);
    const ctx = ctxOf(wet, [...base, barn]);
    expect(canPlace(ctx, BARN, spot.x + 1, spot.y, { ignoreUid: barn.uid })).toEqual({ ok: true, badTiles: [] });
    expect(canPlace(ctxOf(wet, base), BARN, spot.x + 1, spot.y))
      .toEqual({ ok: false, reason: 'water', badTiles: [[spot.x + 3, spot.y + 1]] });
  });

  it('a tile with no Buildable/Diggable property → notBuildable', () => {
    const plain = withBack(map, [[spot.x + 2, spot.y + 2, { index: { Type: 'Grass' } }]]);
    expect(canPlace(ctxOf(plain, base), BARN, spot.x, spot.y))
      .toEqual({ ok: false, reason: 'notBuildable', badTiles: [[spot.x + 2, spot.y + 2]] });
  });

  it('a Buildings-layer map tile → mapObstacle', () => {
    const t: [number, number] = [spot.x + 4, spot.y + 1];
    const blocked: FarmMap = { ...map, hasBuildingsTile: Array.from(map.hasBuildingsTile, (v, i) => (i === t[1] * map.width + t[0] ? 1 : v)) };
    expect(canPlace(ctxOf(blocked, base), BARN, spot.x, spot.y)).toEqual({ ok: false, reason: 'mapObstacle', badTiles: [t] });
  });

  it('the Farmhouse stairs tile (5,5) carries its NoFurniture → noFurnitureHere for buildings', () => {
    const t: [number, number] = [fh.x + 5, fh.y + 5];
    const world = makeWorld(ctxOf(map, base));
    expect(tileProp(world, 'Back', t[0], t[1], 'NoFurniture')).toBe('t');
    expect(tileProp(makeWorld(ctxOf(map, base), fh.uid), 'Back', t[0], t[1], 'NoFurniture'))
      .toBe(map.props.Back[t[1] * map.width + t[0]]?.tile?.NoFurniture ?? map.props.Back[t[1] * map.width + t[0]]?.index?.NoFurniture);
    const r = canPlace(ctxOf(map, base), '(BLD)Shipping Bin', t[0], t[1]);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('noFurnitureHere');
    expect(new Set(r.badTiles.map(key)).has(key(t))).toBe(true);
  });

  it('Greenhouse tile properties: Buildable T around it, entrance not buildable', () => {
    const world = makeWorld(ctxOf(map, base));
    expect(tileProp(world, 'Back', gh.x - 1, gh.y + 2, 'Buildable')).toBe('T');
    expect(tileProp(world, 'Back', gh.x + 3, gh.y + 6, 'Buildable')).toBeUndefined();
    expect(tileProp(world, 'Back', gh.x + 3, gh.y + 6, 'Diggable')).toBeUndefined();
    expect(tileProp(world, 'Back', gh.x + 3, gh.y + 6, 'Type')).toBe('Stone');
    expect(tileProp(world, 'Back', gh.x + 2, gh.y + 1, 'NoSpawn')).toBe('Tree');
    const r = canPlace(ctxOf(map, base), '(BLD)Shipping Bin', gh.x + 2, gh.y + 7);
    expect(r).toMatchObject({ ok: false, reason: 'notBuildable' });
  });

  it('Cabin porch tiles are Buildable f, footprint tiles report NoSpawn All', () => {
    const cabin = pl('(BLD)Cabin', spot.x, spot.y);
    const world = makeWorld(ctxOf(map, [...base, cabin]));
    expect(tileProp(world, 'Back', spot.x, spot.y + 2, 'Buildable')).toBe('f');
    expect(tileProp(world, 'Back', spot.x, spot.y + 2, 'Diggable')).toBeUndefined();
    expect(tileProp(world, 'Back', spot.x + 1, spot.y, 'NoSpawn')).toBe('All');
    expect(tileProp(world, 'Back', spot.x + 1, spot.y, 'Buildable')).toBeUndefined(); // footprint hides the map
  });
});

describe('movableOnly buildings (Farmhouse, Greenhouse: no Builder, only moved via Robin)', () => {
  const map = loadFarm('standard');
  const base = defaults(map);
  const fh = base.find((p) => p.itemId === '(BLD)Farmhouse')!;
  const gh = base.find((p) => p.itemId === '(BLD)Greenhouse')!;
  const spot = findBarnSpot(map);

  it('building a new Farmhouse or Greenhouse is refused (moveOnly) even on a clear spot', () => {
    for (const id of ['(BLD)Farmhouse', '(BLD)Greenhouse']) {
      const r = canPlace(ctxOf(map, base.filter((p) => p.itemId !== id)), id, spot.x, spot.y);
      expect([id, r.ok, r.reason]).toEqual([id, false, 'moveOnly']);
      expect(r.badTiles.length).toBe(item(id).footprint.w * item(id).footprint.h);
    }
  });

  it('moving the same placement is allowed; ignoreUid of another placement does not count as a move', () => {
    expect(canPlace(ctxOf(map, base), '(BLD)Farmhouse', fh.x - 1, fh.y, { ignoreUid: fh.uid }).ok).toBe(true);
    expect(canPlace(ctxOf(map, base), '(BLD)Greenhouse', gh.x, gh.y, { ignoreUid: gh.uid }).ok).toBe(true);
    expect(canPlace(ctxOf(map, base), '(BLD)Greenhouse', spot.x, spot.y, { ignoreUid: fh.uid }).reason).toBe('moveOnly');
  });
});
