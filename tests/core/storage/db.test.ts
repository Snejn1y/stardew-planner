import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('connection failures', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('a transaction that throws resets the connection and the retry succeeds', async () => {
    await putPlan(plan('a', 1));
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new DOMException('closing', 'InvalidStateError'); });
    await putPlan(plan('b', 2));
    expect(spy).toHaveBeenCalledTimes(2);
    expect((await listPlans()).map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('a failed open is not cached', async () => {
    await listPlans(); // connection open
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new DOMException('closing', 'InvalidStateError'); });
    vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => { throw new Error('boom'); });
    await expect(putPlan(plan('c', 3))).rejects.toThrow(); // both attempts hit the failing open? first attempt: transaction throws; retry: open throws
    await putPlan(plan('c', 3));
    expect((await getPlan('c'))?.id).toBe('c');
  });
});
