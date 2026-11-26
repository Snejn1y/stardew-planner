import { describe, expect, it } from 'vitest';
import { decodeHash, encodeHash, toFile } from '../../../src/core/storage/share';

describe('share', () => {
  it('round-trips a 5000-placement plan', () => {
    const placements = Array.from({ length: 5000 }, (_, i) => ({ uid: `uid-${i}`, itemId: '(O)645', x: i % 80, y: Math.floor(i / 80) }));
    const data = JSON.stringify({ version: 1, name: 'Ферма', placements });
    const hash = encodeHash(data);
    expect(hash.startsWith('#p=')).toBe(true);
    expect(decodeHash(hash)).toBe(data);
  });

  it('accepts a hash without the leading #', () => {
    expect(decodeHash(encodeHash('abc').slice(1))).toBe('abc');
  });

  it('returns null for garbage, empty and foreign hashes', () => {
    expect(decodeHash('#p=garbage')).toBeNull();
    expect(decodeHash('#p=')).toBeNull();
    expect(decodeHash('')).toBeNull();
    expect(decodeHash('#other=1')).toBeNull();
  });

  it('wraps a file as application/json', async () => {
    const f = toFile('plan.json', '{"a":1}');
    expect(f.type).toBe('application/json');
    expect(await f.text()).toBe('{"a":1}');
  });
});
