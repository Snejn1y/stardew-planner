import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_DIR } from '../config';

const cache = new Map<string, unknown>();

/** Unpacked Data/<name>.json (English base). */
export function readData<T>(name: string): T {
  if (!cache.has(name)) cache.set(name, JSON.parse(readFileSync(join(CONTENT_DIR, 'Data', `${name}.json`), 'utf8')));
  return cache.get(name) as T;
}
