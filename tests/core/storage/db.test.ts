import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { deletePlan, getPlan, listPlans, putPlan, type StoredPlan } from '../../../src/core/storage/db';

const plan = (id: string, updatedAt: number, extra: Partial<StoredPlan> = {}): StoredPlan => ({ id, name: `plan ${id}`, updatedAt, data: `{"id":"${id}"}`, ...extra });

describe('plan storage', () => {
  beforeEach(async () => { for (const p of await listPlans()) await deletePlan(p.id); });

  it('round-trips a plan', async () => {
    const thumbnail = new Blob(['png'], { type: 'image/png' });
    await putPlan(plan('a', 1, { thumbnail }));
    const got = await getPlan('a');
    expect(got?.name).toBe('plan a');
    expect(got?.data).toBe('{"id":"a"}');
    expect(got?.thumbnail?.size).toBe(3);
    expect(await getPlan('missing')).toBeUndefined();
  });

  it('lists without data, newest first', async () => {
    await putPlan(plan('old', 10));
    await putPlan(plan('new', 30));
    await putPlan(plan('mid', 20));
    const list = await listPlans();
    expect(list.map((p) => p.id)).toEqual(['new', 'mid', 'old']);
    expect(list.every((p) => !('data' in p))).toBe(true);
  });

  it('put replaces and delete removes', async () => {
    await putPlan(plan('a', 1));
    await putPlan({ ...plan('a', 2), name: 'renamed' });
    expect((await listPlans()).length).toBe(1);
    expect((await getPlan('a'))?.name).toBe('renamed');
    await deletePlan('a');
    expect(await getPlan('a')).toBeUndefined();
    await deletePlan('a');
  });
});
