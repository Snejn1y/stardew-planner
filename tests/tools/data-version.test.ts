import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gameDataVersion } from '../../tools/data-version';

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fixture(): string {
  dir = mkdtempSync(join(tmpdir(), 'sfp-data-'));
  mkdirSync(join(dir, 'stardew/farms/standard'), { recursive: true });
  mkdirSync(join(dir, 'stardew/textures/TileSheets'), { recursive: true });
  writeFileSync(join(dir, 'stardew/catalog.json'), '{"items":[]}');
  writeFileSync(join(dir, 'stardew/farms/standard.json'), '{}');
  writeFileSync(join(dir, 'stardew/farms/standard/spring-below.png'), 'png-a');
  writeFileSync(join(dir, 'stardew/textures/TileSheets/Craftables.png'), 'png-b');
  return dir;
}

describe('gameDataVersion', () => {
  it('is stable for the same files and changes when only a sprite or farm background PNG changes', () => {
    const root = fixture();
    const v0 = gameDataVersion(root);
    expect(v0).toMatch(/^[0-9a-f]{10}$/);
    expect(gameDataVersion(root)).toBe(v0);
    writeFileSync(join(root, 'stardew/textures/TileSheets/Craftables.png'), 'png-b2');
    const v1 = gameDataVersion(root);
    expect(v1).not.toBe(v0);
    writeFileSync(join(root, 'stardew/farms/standard/spring-below.png'), 'png-a2');
    expect(gameDataVersion(root)).not.toBe(v1);
  });

  it('changes when a file is added or renamed', () => {
    const root = fixture();
    const v0 = gameDataVersion(root);
    writeFileSync(join(root, 'stardew/textures/TileSheets/extra.png'), 'png-b');
    expect(gameDataVersion(root)).not.toBe(v0);
  });
});
