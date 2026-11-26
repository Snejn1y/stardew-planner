/** Plan storage in IndexedDB (database "sfp", store "plans"). Generic over the string payload. */
export interface StoredPlan { id: string; name: string; updatedAt: number; data: string; thumbnail?: Blob }

const DB_NAME = 'sfp';
const STORE = 'plans';

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); opened = null; };
      db.onclose = () => { opened = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).catch((e: unknown) => { opened = null; throw e; });
  return opened;
}

async function attempt<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      let result: T;
      req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    } catch (e) {
      reject(e);
    }
  });
}

/** One request; on any failure the cached connection is dropped and the request is retried once on a fresh one. */
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  try {
    return await attempt(mode, fn);
  } catch {
    opened = null;
    return attempt(mode, fn);
  }
}

/** All plans without their data, newest first. */
export async function listPlans(): Promise<Omit<StoredPlan, 'data'>[]> {
  const all = await run('readonly', (s) => s.getAll() as IDBRequest<StoredPlan[]>);
  return all
    .map(({ id, name, updatedAt, thumbnail }) => (thumbnail ? { id, name, updatedAt, thumbnail } : { id, name, updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getPlan(id: string): Promise<StoredPlan | undefined> {
  return run('readonly', (s) => s.get(id) as IDBRequest<StoredPlan | undefined>);
}

export async function putPlan(p: StoredPlan): Promise<void> {
  await run('readwrite', (s) => s.put(p));
}

export async function deletePlan(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}
