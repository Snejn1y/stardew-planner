import type { Aoe, CatalogItem } from '../../../src/stardew/data/types';
import { textureSize, textureUrl } from '../textures';
import { readData } from './data';
import { parseText } from './strings';

interface XY { X: number; Y: number }
interface XYWH extends XY { Width: number; Height: number }
interface BuildingData {
  Name: string;
  Texture: string;
  Size: XY;
  SourceRect: XYWH;
  DrawOffset: string | null;
  CollisionMap: string | null;
  AdditionalTilePropertyRadius: number;
  HumanDoor: XY;
  AnimalDoor: XYWH;
  BuildingType: string | null;
  Builder: string | null;
  BuildCondition: string | null;
  BuildingToUpgrade: string | null;
  MagicalConstruction: boolean;
  AllowsFlooringUnderneath: boolean;
  DefaultAction: string | null;
  AdditionalPlacementTiles: { TileArea: XYWH; OnlyNeedsToBePassable: boolean }[] | null;
  TileProperties: { Name: string; Value: string | null; Layer: string; TileArea: XYWH }[] | null;
}

/** BuildingData.TileProperties grouped by layer + area (BuildingData.HasPropertyAtTile: later entries overwrite). */
function tileProperties(d: BuildingData): CatalogItem['tileProperties'] {
  const groups: NonNullable<CatalogItem['tileProperties']> = [];
  for (const p of d.TileProperties ?? []) {
    const a = p.TileArea;
    let g = groups.find((x) => x.layer === p.Layer && x.x === a.X && x.y === a.Y && x.w === a.Width && x.h === a.Height);
    if (!g) groups.push(g = { layer: p.Layer, x: a.X, y: a.Y, w: a.Width, h: a.Height, props: {} });
    g.props[p.Name] = p.Value;
  }
  return groups.length ? groups : undefined;
}

/** JunimoHut.cropHarvestRadius. */
const JUNIMO_HARVEST_RADIUS = 8;

/** Vector2 content value "x, y". */
function parseVector(raw: string | null): [number, number] {
  if (!raw) return [0, 0];
  const [x, y] = raw.split(',').map((s) => Number(s.trim()));
  return [x || 0, y || 0];
}

/**
 * The rect each building class draws on the farm for a new, spring, unpainted building:
 * subclasses' getSourceRectForMenu() (JunimoHut.draw uses it; FishPond.draw draws its 80x80 frame), else
 * Building.getSourceRect() (Data SourceRect, or the full texture when empty) at upgrade level 0 and season 0.
 */
function sourceRect(data: BuildingData): { x: number; y: number; w: number; h: number } {
  const tex = textureSize(data.Texture);
  switch (data.BuildingType) {
    case 'StardewValley.Buildings.JunimoHut': return { x: 0, y: 0, w: 48, h: 64 }; // season index 0 (spring)
    case 'StardewValley.Buildings.FishPond': return { x: 0, y: 0, w: 80, h: 80 };
    case 'StardewValley.Buildings.ShippingBin':
    case 'StardewValley.Buildings.Stable': return { x: 0, y: 0, w: tex.w, h: tex.h };
  }
  const r = data.SourceRect;
  if (!r || (r.X === 0 && r.Y === 0 && r.Width === 0 && r.Height === 0)) return { x: 0, y: 0, w: tex.w, h: tex.h };
  return { x: r.X, y: r.Y, w: r.Width, h: r.Height };
}

/**
 * Tiles where Building.isTilePassable is false (BuildingData.IsTilePassable within occupiesTile(applyTilePropertyRadius)).
 * Undefined when that is exactly the footprint (no CollisionMap).
 */
function blockedTiles(data: BuildingData): [number, number][] | undefined {
  if (data.CollisionMap == null) return undefined;
  const rad = data.AdditionalTilePropertyRadius ?? 0;
  const blocked: [number, number][] = [];
  data.CollisionMap.trim().split('\n').forEach((line, y) => {
    [...line.trim()].forEach((c, x) => {
      const inArea = x >= -rad && x < data.Size.X + rad && y >= -rad && y < data.Size.Y + rad;
      if (c === 'X' && inArea) blocked.push([x, y]);
    });
  });
  const full = blocked.length === data.Size.X * data.Size.Y
    && blocked.every(([x, y]) => x < data.Size.X && y < data.Size.Y);
  return full ? undefined : blocked;
}

export function buildBuildings(): CatalogItem[] {
  const all = readData<Record<string, BuildingData>>('Buildings');
  return Object.entries(all).map(([key, d]) => {
    const w = d.Size.X, h = d.Size.Y;
    const rect = sourceRect(d);
    const [dx, dy] = parseVector(d.DrawOffset);
    const meta: Record<string, string | number | boolean> = {};
    if (d.Builder) meta.builder = d.Builder;
    if (d.BuildingType) meta.buildingType = d.BuildingType;
    if (d.MagicalConstruction) meta.magical = true;
    if (d.BuildingToUpgrade) meta.upgradeFrom = d.BuildingToUpgrade;
    if (d.BuildCondition) meta.buildCondition = d.BuildCondition;
    if (dx !== 0 || dy !== 0) { meta.drawOffsetX = dx; meta.drawOffsetY = dy; }
    // No Builder (Farmhouse, Greenhouse): never in a construction menu, only moved via Robin.
    if (!d.Builder || d.Builder === 'None') meta.movableOnly = true;

    const doors: CatalogItem['doors'] = {};
    if (d.HumanDoor && d.HumanDoor.X >= 0 && d.HumanDoor.Y >= 0) doors.human = [d.HumanDoor.X, d.HumanDoor.Y];
    if (d.AnimalDoor && d.AnimalDoor.X >= 0 && d.AnimalDoor.Y >= 0) {
      doors.animal = [d.AnimalDoor.X, d.AnimalDoor.Y];
      meta.animalDoorW = d.AnimalDoor.Width;
      meta.animalDoorH = d.AnimalDoor.Height;
    }

    let aoe: Aoe | undefined;
    if (d.BuildingType === 'StardewValley.Buildings.JunimoHut') {
      // JunimoHut.areThereMatureCropsWithinRadius: i in [x+1-r, x+2+r), j in [y+1-r, y+2+r).
      aoe = { kind: 'square', minX: 1 - JUNIMO_HARVEST_RADIUS, minY: 1 - JUNIMO_HARVEST_RADIUS, maxX: 1 + JUNIMO_HARVEST_RADIUS, maxY: 1 + JUNIMO_HARVEST_RADIUS };
    }

    // Global-effect buildings (obelisk warp actions, the Gold Clock): the game allows more, but extra copies do nothing.
    const action = d.DefaultAction ?? '';
    const onePerFarm = action.startsWith('ObeliskWarp ') || action === 'BuildingGoldClock';

    const item: CatalogItem = {
      id: `(BLD)${key}`,
      name: parseText(d.Name),
      category: d.Builder === 'Wizard' ? 'Magical Buildings' : 'Buildings',
      kind: 'building',
      layer: 'main',
      footprint: { w, h },
      passable: false,
      sprite: {
        texture: textureUrl(d.Texture),
        ...rect,
        // Building.draw: position (tileX, tileY + tilesHigh) + DrawOffset, origin (0, sourceRect.Height).
        offsetX: dx,
        offsetY: h * 16 - rect.h + dy,
      },
    };
    const blocked = blockedTiles(d);
    if (blocked) item.blocked = blocked;
    if (doors.human || doors.animal) item.doors = doors;
    if (aoe) item.aoe = aoe;
    if (d.AdditionalPlacementTiles?.length) {
      item.placementTiles = d.AdditionalPlacementTiles.map((t) => ({
        x: t.TileArea.X, y: t.TileArea.Y, w: t.TileArea.Width, h: t.TileArea.Height, onlyPassable: t.OnlyNeedsToBePassable,
      }));
    }
    const props = tileProperties(d);
    if (props) item.tileProperties = props;
    if (onePerFarm) item.onePerFarm = true;
    // BuildingData.AllowsFlooringUnderneath (default true); only stored when false (vanilla: the Well).
    if (d.AllowsFlooringUnderneath === false) item.allowsFlooringUnderneath = false;
    if (Object.keys(meta).length) item.meta = meta;
    return item;
  });
}
