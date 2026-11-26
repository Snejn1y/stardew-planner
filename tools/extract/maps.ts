import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import sharp from 'sharp';
import type { FarmMap, FarmTypeId, Rect, Season, TileProps } from '../../src/stardew/data/types';
import { CONTENT_DIR, FARMS } from './config';
import { parseTmx, resolveGid, type RawLayer, type RawMap, type RawTileset } from './tmx';

export const SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];
export const FARMS_OUT_DIR = 'public/game-data/stardew/farms';
/** URL prefix (relative to the app base) under which FARMS_OUT_DIR is served. */
const FARMS_URL = 'game-data/stardew/farms';

/** Game1.whichFarm for each farm type (Meadowlands is the built-in "mod" farm, 7). */
const WHICH_FARM: Record<FarmTypeId, number> = {
  standard: 0, riverland: 1, forest: 2, hilltop: 3, wilderness: 4, fourcorners: 5, beach: 6, meadowlands: 7,
};

export function loadFarmTmx(id: FarmTypeId): RawMap {
  const farm = FARMS.find((f) => f.id === id);
  if (!farm) throw new Error(`unknown farm ${id}`);
  return parseTmx(readFileSync(join(CONTENT_DIR, 'Maps', `${farm.mapFile}.tmx`), 'utf8'));
}

/** ArgUtility.TryGetVector2/TryGetPoint on a space-split map property; null if missing or invalid. */
function propNumbers(props: TileProps, key: string, count: number, integerOnly: boolean): number[] | null {
  const raw = props[key];
  if (raw === undefined) return null;
  const parts = raw.split(' ').filter((s) => s.length > 0);
  if (parts.length < count) return null;
  const nums = parts.slice(0, count).map(Number);
  if (nums.some((n) => !Number.isFinite(n) || (integerOnly && !Number.isInteger(n)))) return null;
  return nums;
}

/** Port of Farm.AddDefaultBuildings' four GetStarter*Location / GetGreenhouseStartLocation calls, plus the Meadowlands Coop from Farm.onNewGame. */
export function defaultBuildings(id: FarmTypeId, mapProps: TileProps): FarmMap['defaultBuildings'] {
  const vec = (key: string, fallback: [number, number]) => propNumbers(mapProps, key, 2, false) ?? fallback;
  // GetMainFarmHouseEntry: FarmHouseEntry (Point) or 64,15; no farmhouse exists yet on a new farm.
  const entry = propNumbers(mapProps, 'FarmHouseEntry', 2, true) ?? [64, 15];
  const greenhouseFallback: [number, number] =
    WHICH_FARM[id] === 5 ? [36, 29] : WHICH_FARM[id] === 6 ? [14, 14] : [25, 10];
  const at = (typeId: string, [x, y]: number[]) => ({ typeId, x: Math.trunc(x), y: Math.trunc(y) });
  const buildings = [
    at('Farmhouse', [entry[0] - 5, entry[1] - 3]),
    at('Greenhouse', vec('GreenhouseLocation', greenhouseFallback)),
    at('Shipping Bin', vec('ShippingBinLocation', [71, 14])),
    at('Pet Bowl', vec('PetBowlLocation', [53, 7])),
  ];
  // Farm.onNewGame: Meadowlands ("MeadowlandsFarm") also starts with a Coop at 54,9 (its fences/animals are not buildings).
  if (id === 'meadowlands') buildings.push(at('Coop', [54, 9]));
  return buildings;
}

/** GameLocation.GetBuildableRectangle (Farm doesn't override it): ValidBuildRect or Empty (= whole map). */
export function buildableRect(mapProps: TileProps): Rect | null {
  const r = propNumbers(mapProps, 'ValidBuildRect', 4, true);
  if (!r || (r[0] === 0 && r[1] === 0 && r[2] === 0 && r[3] === 0)) return null;
  return { x: r[0], y: r[1], w: r[2], h: r[3] };
}

/**
 * GameLocation.updateWarps: "NPCWarp" then "Warp" map properties, split by spaces into
 * "fromX fromY toLocation toX toY" groups; groups that are short or have a non-integer X/Y are skipped.
 */
export function warps(mapProps: TileProps): FarmMap['warps'] {
  const out: FarmMap['warps'] = [];
  const int = (s: string) => (/^[+-]?\d+$/.test(s.trim()) ? Number(s) : NaN);
  for (const key of ['NPCWarp', 'Warp']) {
    const raw = mapProps[key];
    if (raw == null) continue;
    const f = raw.split(' ').filter((t) => t.length > 0); // ArgUtility.SplitBySpace (RemoveEmptyEntries)
    for (let j = 0; j < f.length; j += 5) {
      if (f.length < j + 5) continue;
      const [x, y, tx, ty] = [int(f[j]), int(f[j + 1]), int(f[j + 3]), int(f[j + 4])];
      if ([x, y, tx, ty].some(Number.isNaN)) continue;
      out.push({ x, y, target: f[j + 2] });
    }
  }
  return out;
}

/** Paths-layer tile index → Bush size (GameLocation.loadPathsLayerObjectsInArea). */
const BUSH_PATH_INDEX: Record<number, number> = { 24: 2, 25: 1, 26: 0, 33: 4 };

/** Port of Bush.isDestroyable() for a bush on the Farm. */
export function isBushDestroyable(id: FarmTypeId, size: number, x: number, y: number): boolean {
  if (size === 3) return true;
  const inRect = (rx: number, ry: number, rw: number, rh: number) => x >= rx && x < rx + rw && y >= ry && y < ry + rh;
  switch (WHICH_FARM[id]) {
    case 2: return (x === 13 && y === 35) || (x === 37 && y === 9) || inRect(43, 11, 34, 50);
    case 1: return inRect(32, 11, 11, 25);
    case 3: return inRect(24, 56, 10, 8);
    case 6: return inRect(20, 44, 36, 44);
    default: return false;
  }
}

/** Bushes spawned from the Paths layer that the player can never remove (map-baked obstacles). */
export function permanentBushes(id: FarmTypeId, map: RawMap): FarmMap['permanentBushes'] {
  const paths = map.layers.find((l) => l.name === 'Paths');
  const out: FarmMap['permanentBushes'] = [];
  paths?.gids.forEach((gid, i) => {
    const r = resolveGid(map, gid);
    const size = r ? BUSH_PATH_INDEX[r.tileId] : undefined;
    if (size === undefined) return;
    const x = i % paths.width, y = Math.floor(i / paths.width);
    if (!isBushDestroyable(id, size, x, y)) out.push({ x, y, size });
  });
  return out;
}

/** GameLocation.SortLayers: layers named <key> or <key><int>, ordered by the int. */
export function layerGroup(map: RawMap, key: string): RawLayer[] {
  return map.layers
    .map((l) => ({ l, suffix: l.name.slice(key.length) }))
    .filter(({ l, suffix }) => l.name.startsWith(key) && (suffix === '' || /^[+-]?\d+$/.test(suffix)))
    .map(({ l, suffix }, order) => ({ l, n: suffix === '' ? 0 : Number(suffix), order }))
    .sort((a, b) => a.n - b.n || a.order - b.order)
    .map(({ l }) => l);
}

/** GameLocation.GetSeasonalTilesheetName. */
export function seasonalSheet(source: string, season: Season): string {
  const dir = posix.dirname(source.replace(/\\/g, '/'));
  const file = posix.basename(source.replace(/\\/g, '/'));
  if (!/^(spring|summer|fall|winter)_/.test(file)) return source;
  const seasonal = season + file.slice(file.indexOf('_'));
  return dir === '.' ? seasonal : `${dir}/${seasonal}`;
}

interface Sheet { data: Buffer; width: number; height: number }
const sheetCache = new Map<string, Promise<Sheet>>();

function loadSheet(file: string): Promise<Sheet> {
  let p = sheetCache.get(file);
  if (!p) {
    p = sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      .then(({ data, info }) => ({ data, width: info.width, height: info.height }));
    sheetCache.set(file, p);
  }
  return p;
}

/** Image file for a tileset in a season; falls back to the spring sheet if the seasonal one is missing. */
function sheetFile(source: string, season: Season): string {
  const seasonal = join(CONTENT_DIR, 'Maps', `${seasonalSheet(source, season)}.png`);
  if (existsSync(seasonal)) return seasonal;
  const original = join(CONTENT_DIR, 'Maps', `${source}.png`);
  if (!existsSync(original)) throw new Error(`tilesheet not found: ${original}`);
  return original;
}

/** Draw layers in order (source-over), first animation frame. Returns RGBA pixels. */
export async function renderLayers(map: RawMap, layers: RawLayer[], season: Season): Promise<Buffer> {
  const tw = map.tileWidth, th = map.tileHeight;
  const W = map.width * tw, H = map.height * th;
  const out = Buffer.alloc(W * H * 4);
  const sheets = new Map<RawTileset, Sheet>();
  for (const ts of map.tilesets) sheets.set(ts, await loadSheet(sheetFile(ts.image, season)));
  for (const layer of layers) {
    for (let i = 0; i < layer.gids.length; i++) {
      const r = resolveGid(map, layer.gids[i]);
      if (!r) continue;
      const sheet = sheets.get(r.tileset)!;
      const sx = (r.drawId % r.tileset.columns) * r.tileset.tileWidth;
      const sy = Math.floor(r.drawId / r.tileset.columns) * r.tileset.tileHeight;
      const dx = (i % layer.width) * tw, dy = Math.floor(i / layer.width) * th;
      for (let y = 0; y < th; y++) {
        if (sy + y >= sheet.height || dy + y >= H) break;
        for (let x = 0; x < tw; x++) {
          if (sx + x >= sheet.width || dx + x >= W) break;
          const s = ((sy + y) * sheet.width + sx + x) * 4;
          const d = ((dy + y) * W + dx + x) * 4;
          const sa = sheet.data[s + 3];
          if (sa === 0) continue;
          if (sa === 255) {
            sheet.data.copy(out, d, s, s + 4);
            continue;
          }
          const a = sa / 255, da = out[d + 3] / 255;
          const oa = a + da * (1 - a);
          for (let c = 0; c < 3; c++) {
            out[d + c] = Math.round((sheet.data[s + c] * a + out[d + c] * da * (1 - a)) / oa);
          }
          out[d + 3] = Math.round(oa * 255);
        }
      }
    }
  }
  return out;
}

/** Rows holding any Front tile. */
export function frontRows(layers: RawLayer[], width: number): number[] {
  const rows = new Set<number>();
  for (const l of layers) l.gids.forEach((g, i) => { if (g) rows.add(Math.floor(i / width)); });
  return [...rows].sort((a, b) => a - b);
}

function occupancy(layer: RawLayer | undefined, size: number): number[] {
  return layer ? layer.gids.map((g) => (g ? 1 : 0)) : new Array(size).fill(0);
}

export async function buildFarmMap(id: FarmTypeId): Promise<FarmMap> {
  const map = loadFarmTmx(id);
  const layer = (name: string) => map.layers.find((l) => l.name === name);
  const size = map.width * map.height;
  const below = [...layerGroup(map, 'Back'), ...layerGroup(map, 'Buildings')];
  // Front tiles sort by row with the placements (the scene cuts the image into rows); AlwaysFront covers everything.
  const front = layerGroup(map, 'Front');
  const above = layerGroup(map, 'AlwaysFront');

  const backgrounds = {} as FarmMap['backgrounds'];
  for (const season of SEASONS) {
    const urls = {
      below: `${FARMS_URL}/${id}/${season}-below.png`,
      front: `${FARMS_URL}/${id}/${season}-front.png`,
      above: `${FARMS_URL}/${id}/${season}-above.png`,
    };
    for (const [part, layers] of [['below', below], ['front', front], ['above', above]] as const) {
      const pixels = await renderLayers(map, layers, season);
      const file = join(FARMS_OUT_DIR, id, `${season}-${part}.png`);
      mkdirSync(dirname(file), { recursive: true });
      await sharp(pixels, { raw: { width: map.width * map.tileWidth, height: map.height * map.tileHeight, channels: 4 } })
        .png({ compressionLevel: 9, effort: 10 })
        .toFile(file);
    }
    backgrounds[season] = urls;
  }

  const farmMap: FarmMap = {
    id,
    width: map.width,
    height: map.height,
    hasBack: occupancy(layer('Back'), size),
    hasBuildingsTile: occupancy(layer('Buildings'), size),
    props: { Back: map.props.Back ?? {}, Buildings: map.props.Buildings ?? {} },
    buildableRect: buildableRect(map.properties),
    defaultBuildings: defaultBuildings(id, map.properties),
    permanentBushes: permanentBushes(id, map),
    warps: warps(map.properties),
    backgrounds,
    frontRows: frontRows(front, map.width),
  };
  mkdirSync(FARMS_OUT_DIR, { recursive: true });
  writeFileSync(join(FARMS_OUT_DIR, `${id}.json`), JSON.stringify(farmMap));
  return farmMap;
}
