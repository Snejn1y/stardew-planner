import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parseTmx, resolveGid } from '../../tools/extract/tmx';

const mini = () => parseTmx(readFileSync('tests/fixtures/mini.tmx', 'utf8'));

describe('parseTmx', () => {
  it('parses size, layers and merged tile properties', () => {
    const m = mini();
    expect(m.width).toBe(4);
    expect(m.height).toBe(3);
    expect(m.layers.map((l) => l.name)).toEqual(['Back', 'Buildings']);
    expect(m.properties).toEqual({ Outdoors: 'T' });
    expect(m.props.Back[2 * 4 + 1]).toEqual({ index: { Diggable: 'T' } });
    // bool-typed property keeps its written value
    expect(m.props.Buildings[1 * 4 + 3]).toEqual({ index: { Buildable: 'True' } });
    // tiles without properties are absent (sparse)
    expect(m.props.Back[0]).toBeUndefined();
  });

  it('keeps per-tile TileData properties separate from tileset properties', () => {
    expect(mini().props.Back[1 * 4 + 1]).toEqual({ tile: { Type: 'Stone' }, index: { Type: 'Grass' } });
  });

  it('reads layer gids row-major with 0 for empty', () => {
    const back = mini().layers[0];
    expect(back.gids).toEqual([1, 1, 1, 1, 1, 3, 1, 1, 1, 2, 0, 1]);
  });

  it('resolves gids to tileset + drawn tile (first animation frame)', () => {
    const m = mini();
    expect(resolveGid(m, 0)).toBeNull();
    const r = resolveGid(m, 3)!;
    expect(r.tileset.image).toBe('spring_mini');
    expect(r.tileId).toBe(2);
    expect(r.drawId).toBe(2);
    expect(m.tilesets[0].tiles[2].animation).toEqual([2, 3]);
  });
});
