import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { History } from '../../../src/core/history';
import type { Catalog, FarmMap } from '../../../src/stardew/data/types';
import {
  addCmd, removeCmd, moveCmd, newPlan, indexPlan, serialize, deserialize, type Plan, type Placement,
} from '../../../src/stardew/plan/model';

const catalog: Catalog = JSON.parse(readFileSync('public/game-data/stardew/catalog.json', 'utf8'));
const loadFarm = (id: string): FarmMap => JSON.parse(readFileSync(`public/game-data/stardew/farms/${id}.json`, 'utf8'));
const empty = (): Plan => ({ version: 1, name: 't', farm: 'standard', season: 'spring', placements: [] });
let n = 0;
const pl = (itemId: string, x: number, y: number): Placement => ({ uid: `u${n++}`, itemId, x, y });
const flooringId = catalog.items.find((i) => i.layer === 'ground' && i.footprint.w === 1 && i.footprint.h === 1)!.id;

describe('plan history', () => {
  it('a stroke of 5 adds undoes in one step', () => {
    const h = new History<Plan>(empty());
    h.begin(); for (let i = 0; i < 5; i++) h.push(addCmd(pl(flooringId, i, 0))); h.end();
    expect(h.state.placements).toHaveLength(5);
    h.undo();
    expect(h.state.placements).toHaveLength(0);
    h.redo();
    expect(h.state.placements).toHaveLength(5);
  });
  it('push after undo clears redo', () => {
    const h = new History<Plan>(empty());
    h.push(addCmd(pl(flooringId, 0, 0))); h.undo();
    h.push(addCmd(pl(flooringId, 1, 0)));
    expect(h.canRedo()).toBe(false);
  });
  it('remove and move are reversible', () => {
    const a = pl(flooringId, 1, 1), b = pl(flooringId, 2, 2);
    const h = new History<Plan>({ ...empty(), placements: [a, b] });
    h.push(removeCmd(a.uid));
    expect(h.state.placements).toEqual([b]);
    h.undo();
    expect(h.state.placements).toEqual([a, b]);
    h.push(moveCmd(b.uid, 9, 9));
    expect(h.state.placements[1]).toMatchObject({ x: 9, y: 9 });
    h.undo();
    expect(h.state.placements[1]).toMatchObject({ x: 2, y: 2 });
  });
});

describe('newPlan', () => {
  it('places the 4 default buildings', () => {
    const map = loadFarm('standard');
    const plan = newPlan('standard', map, catalog);
    expect(plan.placements).toHaveLength(4);
    expect(plan.placements.map((p) => p.itemId).sort()).toEqual(['(BLD)Farmhouse', '(BLD)Greenhouse', '(BLD)Pet Bowl', '(BLD)Shipping Bin']);
    for (const b of map.defaultBuildings) {
      expect(plan.placements.some((p) => p.itemId === `(BLD)${b.typeId}` && p.x === b.x && p.y === b.y)).toBe(true);
    }
    expect(new Set(plan.placements.map((p) => p.uid)).size).toBe(4);
  });
  it('meadowlands also has a coop', () => {
    const plan = newPlan('meadowlands', loadFarm('meadowlands'), catalog);
    expect(plan.placements.map((p) => p.itemId)).toContain('(BLD)Coop');
  });
  it('throws when a default building is missing from the catalog', () => {
    expect(() => newPlan('standard', loadFarm('standard'), { items: [] })).toThrow();
  });
});

describe('indexPlan', () => {
  it('finds a 7x4 barn from any covered tile and not outside it', () => {
    const barn = catalog.items.find((i) => i.id === '(BLD)Barn')!;
    expect(barn.footprint).toEqual({ w: 7, h: 4 });
    const p = pl('(BLD)Barn', 10, 20);
    const idx = indexPlan({ ...empty(), placements: [p] }, catalog);
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 7; dx++) expect(idx.at('main', 10 + dx, 20 + dy)).toBe(p);
    for (const [x, y] of [[9, 20], [17, 20], [10, 19], [10, 24]]) expect(idx.at('main', x, y)).toBeUndefined();
    expect(idx.at('ground', 10, 20)).toBeUndefined();
    expect(idx.byItem('(BLD)Barn')).toEqual([p]);
    expect(idx.byItem('nope')).toEqual([]);
  });
  it('5000 adds stay well under 1 ms each (loose bound)', () => {
    const h = new History<Plan>(empty());
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) h.push(addCmd({ uid: `p${i}`, itemId: flooringId, x: i % 100, y: Math.floor(i / 100) }));
    const addMs = performance.now() - t0;
    const t1 = performance.now();
    const idx = indexPlan(h.state, catalog);
    const idxMs = performance.now() - t1;
    expect(idx.at('ground', 3, 2)?.uid).toBe('p203');
    expect(addMs).toBeLessThan(2500);
    expect(idxMs).toBeLessThan(500);
  });
});

describe('serialization', () => {
  it('round-trips', () => {
    const plan = newPlan('forest', loadFarm('forest'), catalog);
    const r = deserialize(serialize(plan), catalog);
    expect(r.error).toBeUndefined();
    expect(r.plan).toEqual(plan);
    expect(r.dropped).toEqual([]);
  });
  it('drops unknown item ids and reports them once', () => {
    const plan = { ...empty(), placements: [pl(flooringId, 0, 0), pl('(X)gone', 1, 1), pl('(X)gone', 2, 2)] };
    const r = deserialize(JSON.stringify(plan), catalog);
    expect(r.plan!.placements).toHaveLength(1);
    expect(r.dropped).toEqual(['(X)gone']);
  });
  it('version 2 returns plan null and an error, does not throw', () => {
    const r = deserialize(JSON.stringify({ ...empty(), version: 2 }), catalog);
    expect(r.plan).toBeNull();
    expect(r.error).toBeTruthy();
  });
  it('never throws on garbage', () => {
    const bad = [
      '', '{', 'null', '[]', '42', '{"version":1}',
      '{"version":1,"name":"a","farm":"standard","season":"spring","placements":[null]}',
      '{"version":1,"name":"a","farm":"mars","season":"spring","placements":[]}',
    ];
    for (const s of bad) {
      const r = deserialize(s, catalog);
      expect(r.plan).toBeNull();
      expect(r.error).toBeTruthy();
    }
  });
});
