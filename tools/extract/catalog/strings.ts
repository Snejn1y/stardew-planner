import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_DIR } from '../config';

const cache = new Map<string, Record<string, string>>();

/** Game1.content.LoadString("Strings\\File:Key", args) against the English (base) Strings files. */
export function loadString(path: string, args: string[] = []): string {
  const sep = path.indexOf(':');
  if (sep < 0) throw new Error(`bad string path ${path}`);
  const asset = path.slice(0, sep).replace(/\\/g, '/');
  const key = path.slice(sep + 1);
  let file = cache.get(asset);
  if (!file) {
    file = JSON.parse(readFileSync(join(CONTENT_DIR, `${asset}.json`), 'utf8')) as Record<string, string>;
    cache.set(asset, file);
  }
  const text = file[key];
  if (text === undefined) throw new Error(`missing string ${path}`);
  return text.replace(/\{(\d+)\}/g, (m, i: string) => args[Number(i)] ?? m);
}

/** TokenParser.ParseText, supporting the [LocalizedText ...] token (the only one used by catalog names). */
export function parseText(text: string): string {
  return text.replace(/\[([^\[\]]+)\]/g, (whole, body: string) => {
    const query = body.trim().split(/\s+/);
    if (query[0].toLowerCase() !== 'localizedtext') throw new Error(`unsupported token ${whole}`);
    return loadString(query[1], query.slice(2));
  });
}
