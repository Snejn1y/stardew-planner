import { inflateSync, gunzipSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import type { TilePropSources, TileProps } from '../../src/stardew/data/types';

export interface RawTile {
  props: TileProps;
  /** Frame tile ids, if animated. */
  animation?: number[];
}

export interface RawTileset {
  firstgid: number;
  name: string;
  /** Image source as written in the TMX (no extension, relative to Maps/). */
  image: string;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  tileCount: number;
  tiles: Record<number, RawTile>;
}

export interface RawLayer {
  name: string;
  width: number;
  height: number;
  /** Row-major global tile ids; 0 = empty. Flip flags are stripped. */
  gids: number[];
}

export interface RawMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  properties: TileProps;
  tilesets: RawTileset[];
  layers: RawLayer[];
  /** layer name → sparse index (y*width+x) → property sources: `index` = tileset props of the drawn tile, `tile` = per-tile TileData. */
  props: Record<string, Record<number, TilePropSources>>;
}

const FLIP_MASK = 0x1fffffff;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => ['tileset', 'tile', 'layer', 'objectgroup', 'object', 'property', 'frame'].includes(name),
});

type XmlNode = Record<string, any>;

function readProps(node: XmlNode | undefined): TileProps {
  const out: TileProps = {};
  for (const p of node?.properties?.property ?? []) out[p.name] = String(p.value ?? p['#text'] ?? '');
  return out;
}

function decodeData(data: XmlNode, count: number): number[] {
  const text = String(data['#text'] ?? '').trim();
  let gids: number[];
  if (data.encoding === 'csv') {
    gids = text.split(',').map((s) => Number(s.trim()));
  } else if (data.encoding === 'base64') {
    let buf = Buffer.from(text, 'base64');
    if (data.compression === 'zlib') buf = inflateSync(buf);
    else if (data.compression === 'gzip') buf = gunzipSync(buf);
    else if (data.compression) throw new Error(`unsupported TMX compression: ${data.compression}`);
    gids = [];
    for (let i = 0; i < buf.length; i += 4) gids.push(buf.readUInt32LE(i));
  } else {
    throw new Error(`unsupported TMX layer encoding: ${data.encoding ?? 'xml'}`);
  }
  if (gids.length !== count) throw new Error(`layer data has ${gids.length} tiles, expected ${count}`);
  return gids.map((g) => (g & FLIP_MASK) >>> 0);
}

export function parseTmx(xml: string): RawMap {
  const map: XmlNode = parser.parse(xml).map;
  const width = Number(map.width);
  const height = Number(map.height);
  const tileWidth = Number(map.tilewidth);
  const tileHeight = Number(map.tileheight);

  const tilesets: RawTileset[] = (map.tileset ?? []).map((ts: XmlNode) => {
    if (ts.source) throw new Error(`external tilesets are not supported: ${ts.source}`);
    if (Number(ts.margin ?? 0) || Number(ts.spacing ?? 0)) throw new Error(`tileset ${ts.name}: margin/spacing not supported`);
    const tiles: Record<number, RawTile> = {};
    for (const t of ts.tile ?? []) {
      const tile: RawTile = { props: readProps(t) };
      const frames = t.animation?.frame;
      if (frames?.length) tile.animation = frames.map((f: XmlNode) => Number(f.tileid));
      tiles[Number(t.id)] = tile;
    }
    return {
      firstgid: Number(ts.firstgid),
      name: String(ts.name),
      image: String(ts.image.source),
      tileWidth: Number(ts.tilewidth),
      tileHeight: Number(ts.tileheight),
      columns: Number(ts.columns),
      tileCount: Number(ts.tilecount),
      tiles,
    };
  });
  tilesets.sort((a, b) => a.firstgid - b.firstgid);

  const layers: RawLayer[] = (map.layer ?? []).map((l: XmlNode) => ({
    name: String(l.name),
    width: Number(l.width),
    height: Number(l.height),
    gids: decodeData(l.data, Number(l.width) * Number(l.height)),
  }));

  const raw: RawMap = { width, height, tileWidth, tileHeight, properties: readProps(map), tilesets, layers, props: {} };

  // Tileset (per tile index) properties of the tile as drawn.
  for (const layer of layers) {
    const out: Record<number, TilePropSources> = {};
    layer.gids.forEach((gid, i) => {
      const r = resolveGid(raw, gid);
      if (!r) return;
      const p = r.tileset.tiles[r.drawId]?.props;
      if (p && Object.keys(p).length) out[i] = { index: { ...p } };
    });
    raw.props[layer.name] = out;
  }

  // Per-tile instance properties: objectgroup named like the layer, objects named "TileData".
  for (const group of map.objectgroup ?? []) {
    const name = String(group.name);
    const layer = layers.find((l) => l.name === name);
    if (!layer) continue;
    const out = raw.props[name];
    for (const obj of group.object ?? []) {
      if (obj.name !== 'TileData') continue;
      const x = Math.floor(Number(obj.x) / tileWidth);
      const y = Math.floor(Number(obj.y) / tileHeight);
      const i = y * layer.width + x;
      // Instance properties exist only on an actual tile.
      if (!layer.gids[i]) continue;
      const p = readProps(obj);
      if (Object.keys(p).length) out[i] = { ...out[i], tile: { ...out[i]?.tile, ...p } };
    }
  }
  return raw;
}

/**
 * Resolve a global tile id. `drawId` is the first animation frame (what is shown at time 0
 * and whose tile-index properties xTile reports for an AnimatedTile at frame 0).
 */
export function resolveGid(map: RawMap, gid: number): { tileset: RawTileset; tileId: number; drawId: number } | null {
  if (!gid) return null;
  let tileset: RawTileset | undefined;
  for (const ts of map.tilesets) if (ts.firstgid <= gid) tileset = ts;
  if (!tileset) throw new Error(`gid ${gid} has no tileset`);
  const tileId = gid - tileset.firstgid;
  const drawId = tileset.tiles[tileId]?.animation?.[0] ?? tileId;
  return { tileset, tileId, drawId };
}
