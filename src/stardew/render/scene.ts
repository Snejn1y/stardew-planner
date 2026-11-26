/**
 * Pixi scene: one Application per canvas, rendered on demand (only after a change), nearest-neighbour textures.
 * Draw order: `below` PNG, ground placements, main placements + permanent map bushes depth-sorted by footprint
 * bottom y (then x, then plan order), `above` PNG, grid (when on), overlays (AOE, coverage gaps, preview tiles,
 * ghosts, refused-tile flash, warning badges, selection outlines, selection rectangle).
 * Sprites are kept per placement uid and reused across setPlan calls; textures are cached per source rect.
 * Fences, floors and tilled soil draw the piece their neighbours select (render/connect.ts); only changed placements
 * and their neighbours are re-chosen on each setPlan.
 */
import { Application, Container, Graphics, GraphicsContext, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { TILE, type Camera } from '../../core/grid/camera';
import { assetUrl } from '../data/load';
import type { Catalog, CatalogItem, FarmMap, Season, SpriteRef } from '../data/types';
import type { Plan } from '../plan/model';
import { aoeTiles } from '../rules/aoe';
import { isTileOnMap } from '../rules/tiles';
import { connectedSprite, isConnected, type NeighbourAt } from './connect';
import { frontZ, groundZ, mainZ, STRIDE } from './depth';
import { AOE_COLORS, aoeKind, CROW_COLOR, DRY_COLOR, type AoeKind } from './aoeStyle';
import type { PlacementCheck } from '../rules/check';
import type { Warning } from '../rules/warnings';

export interface Ghost { itemId: string; tx: number; ty: number; check: PlacementCheck }

const SEASON_INDEX: Record<Season, number> = { spring: 0, summer: 1, fall: 2, winter: 3 };
const BUSH_TEXTURE = 'game-data/stardew/textures/TileSheets/bushes.png';
/** Grid line opacity: stronger when zoomed out, where lines are only a screen pixel apart from the tiles' detail. */
/** iPad Safari refuses canvases above 16 777 216 px; stay a little under. */
const MAX_CANVAS_PX = 16_000_000;
/** Side of one rendered piece of a large picture (fits every GPU's texture limit). */
const EXPORT_CHUNK_PX = 2048;
/** Grid opacity in an exported picture (1 image px lines). */
const EXPORT_GRID_ALPHA = 0.3;

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
}

const gridAlpha = (scale: number) => (scale >= 2 ? 0.18 : scale >= 1 ? 0.28 : 0.4);

const AOE_COLOR = 0x3fa9f5;
const MARQUEE_COLOR = 0xfff27a;
const BAD_COLOR = 0xff2020;
const OK_COLOR = 0x40e040;
const GHOST_BAD_TINT = 0xff7070;
const FLASH_MS = 400;
const SELECT_COLOR = 0xfff27a;

interface Entry {
  uid: string; item: CatalogItem; x: number; y: number; node: Container;
  /** Connected items (fence, floor, tilled soil): key of the piece currently drawn; '' until first drawn. */
  piece?: string;
}

/** Tile key for the connected-item lookups (wider than any farm; neighbours just off the map never collide with a real tile). */
const TKEY = 4096;
const tkey = (x: number, y: number) => y * TKEY + x;
const pieceKey = (r: SpriteRef): string =>
  `${r.texture}|${r.x}|${r.y}|${r.w}|${r.h}|${r.offsetX}|${r.offsetY}${r.flipX ? '|f' : ''}${r.underlays ? `<${r.underlays.map(pieceKey).join(';')}>` : ''}${r.overlays ? `[${r.overlays.map(pieceKey).join(';')}]` : ''}`;

/** Bush.setUpSourceRect + Bush.draw (tileSheetOffset 0, unflipped) in world px: source rect and top-left offset from the tile. */
export function bushSprite(size: number, season: Season): { ref: SpriteRef; width: number } | null {
  const s = SEASON_INDEX[season];
  const ref = (x: number, y: number, w: number, h: number, offsetY: number): SpriteRef =>
    ({ texture: BUSH_TEXTURE, x, y, w, h, offsetX: 0, offsetY });
  switch (size) {
    case 0: return { ref: ref(s * 32, 224, 16, 32, -16), width: 1 };
    case 1: {
      const n = s * 64; // texture is 128 px wide
      return { ref: ref(n % 128, Math.floor(n / 128) * 48, 32, 48, -32), width: 2 };
    }
    case 2: {
      const [x, y] = season === 'fall' ? [48, 128] : season === 'winter' ? [0, 176] : [0, 128];
      return { ref: ref(x, y, 48, 48, -32), width: 3 };
    }
    case 4: return { ref: ref(0, 320, 32, 32, -16), width: 2 };
    default: return null;
  }
}

function loadImageSource(rel: string): Promise<ImageSource> {
  const img = new Image();
  img.src = assetUrl(rel);
  return img.decode().then(() => new ImageSource({ resource: img, scaleMode: 'nearest' }));
}

const warned = new Set<string>();
/** Like loadImageSource, but a failed load warns once per URL and yields null (drawn as Texture.EMPTY). */
function tryLoadImageSource(rel: string): Promise<ImageSource | null> {
  return loadImageSource(rel).catch((e: unknown) => {
    if (!warned.has(rel)) { warned.add(rel); console.warn(`Scene: texture failed to load, drawing nothing for it: ${rel}`, e); }
    return null;
  });
}

/** Per-channel multiply of two 0xRRGGBB colours. */
function multiplyColor(a: number, b: number): number {
  const ch = (shift: number) => Math.round((((a >> shift) & 0xff) * ((b >> shift) & 0xff)) / 255) << shift;
  return ch(16) | ch(8) | ch(0);
}

function spriteRefs(item: CatalogItem, season: Season): SpriteRef {
  return item.seasonSprites?.[season] ?? item.sprite;
}

export class Scene {
  private readonly app = new Application();
  private readonly canvas: HTMLCanvasElement;
  private readonly items: Map<string, CatalogItem>;
  private readonly ready: Promise<void>;
  private readonly resizeObserver: ResizeObserver;
  /** Element whose size the canvas follows. */
  private readonly host: HTMLElement;

  private readonly world = new Container({ isRenderGroup: true }); // camera transform
  private readonly content = new Container();                     // world px
  private readonly below = new Sprite();
  private readonly above = new Sprite();
  private readonly ground = new Container({ sortableChildren: true });
  private readonly main = new Container({ sortableChildren: true });
  private readonly bushes: Container[] = [];
  /** The Front layer cut into tile rows, each sorted in `main`. */
  private readonly frontRows: Sprite[] = [];
  private readonly grid = new Graphics();
  private readonly overlay = new Container();
  private readonly aoeG = new Graphics();
  private readonly previewG = new Graphics();
  private readonly ghost = new Container();
  private readonly gapG = new Graphics();
  private readonly marqueeG = new Graphics();
  private readonly ghostAoeG = new Graphics();
  private readonly ghostBadG = new Graphics();
  private readonly badges = new Container();
  private readonly badgeCtx = new GraphicsContext()
    .circle(0, 0, 4).fill(0xffd23f).stroke({ width: 1, color: 0x3a2400 })
    .rect(-0.5, -2.5, 1, 3).fill(0x3a2400).rect(-0.5, 1.5, 1, 1).fill(0x3a2400);
  private readonly selG = new Graphics();
  private readonly flashG = new Graphics();
  /** Refused tiles flashing red, each with the time (ms) it stops. */
  private flashes: { tiles: [number, number][]; until: number }[] = [];
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly sources = new Map<string, ImageSource>();
  private readonly frames = new Map<string, Texture>();
  private bgTextures: Texture[] = [];

  private map: FarmMap | null = null;
  private season: Season = 'spring';
  private farmToken = 0;
  private plan: Plan | null = null;
  private warnings: Warning[] = [];
  private readonly entries = new Map<string, Entry>();
  /** Connected placements by kind ('fence' | 'flooring' | 'hoedirt') and tile, for neighbour lookups. */
  private readonly connected = new Map<string, Map<number, Entry>>([['fence', new Map()], ['flooring', new Map()], ['hoedirt', new Map()]]);
  /** Tiles (per kind) whose connected piece must be re-chosen: changed placements and their 8 neighbours. */
  private readonly dirty = new Map<string, Set<number>>([['fence', new Set()], ['flooring', new Set()], ['hoedirt', new Set()]]);
  private readonly seen = new Set<string>();
  private ghostStates: Ghost[] = [];
  private aoeKinds = new Set<AoeKind>();
  private showGrid = true;
  private selection: string[] = [];
  private marquee: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private cam: Camera = { x: 0, y: 0, scale: 1 };
  private live = false;   // textures + farm ready
  private raf = 0;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, catalog: Catalog) {
    this.canvas = canvas;
    canvas.dataset.scene = '';
    canvas.dataset.ready = 'false';
    this.items = new Map(catalog.items.map((i) => [i.id, i]));

    this.content.addChild(this.below, this.ground, this.main, this.above, this.grid, this.overlay);
    this.ghost.alpha = 0.5;
    this.overlay.addChild(this.aoeG, this.gapG, this.previewG, this.ghostAoeG, this.ghost, this.ghostBadG, this.flashG, this.badges, this.selG, this.marqueeG);
    this.world.addChild(this.content);

    const textures = new Set<string>([BUSH_TEXTURE]);
    const addRef = (r: SpriteRef) => { textures.add(r.texture); r.underlays?.forEach(addRef); r.overlays?.forEach(addRef); };
    for (const item of catalog.items) { addRef(item.sprite); Object.values(item.seasonSprites ?? {}).forEach(addRef); }

    const host = this.host = canvas.parentElement ?? canvas;
    this.ready = Promise.all([
      this.app.init({
        canvas, width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight),
        resolution: window.devicePixelRatio || 1, autoDensity: true, antialias: false, roundPixels: true,
        backgroundColor: 0x1b1b1b, autoStart: false, sharedTicker: false, preference: 'webgl',
      }),
      ...[...textures].map((t) => tryLoadImageSource(t).then((s) => { if (s) this.sources.set(t, s); })),
    ]).then(() => {
      this.app.ticker.stop();
      this.app.stage.addChild(this.world);
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (this.destroyed || !this.live) return;
      this.app.renderer.resize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
      this.requestRender();
    });
    this.resizeObserver.observe(host);
  }

  async setFarm(map: FarmMap, season: Season): Promise<void> {
    const token = ++this.farmToken;
    this.canvas.dataset.ready = 'false';
    await this.ready;
    const bg = map.backgrounds[season];
    const [below, front, above] = await Promise.all([bg.below, bg.front, bg.above].map(tryLoadImageSource));
    if (this.destroyed || token !== this.farmToken) { below?.destroy(); front?.destroy(); above?.destroy(); return; }

    const oldBg = this.bgTextures;
    this.bgTextures = [];
    const whole = (src: ImageSource | null) => {
      if (!src) return Texture.EMPTY;
      const t = new Texture({ source: src });
      this.bgTextures.push(t);
      return t;
    };
    this.below.texture = whole(below);
    this.above.texture = whole(above);
    this.buildFrontRows(map, front);
    for (const t of oldBg) t.destroy(true);

    // Connected pieces depend on both the season (sprites) and the map (size / edges).
    const seasonChanged = season !== this.season || map !== this.map;
    this.map = map;
    this.season = season;
    if (seasonChanged) {
      for (const e of this.entries.values()) {
        if (isConnected(e.item)) { e.piece = ''; this.drawPiece(e); } else this.fillNode(e.node, spriteRefs(e.item, season), 0xffffff);
      }
    }
    this.buildBushes(map, season);
    this.buildGrid(map);
    this.live = true;
    this.app.renderer.resize(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
    this.applyCamera();
    if (this.plan) this.syncPlan();
    this.syncGhost();
    this.app.render();
    this.canvas.dataset.ready = 'true';
  }

  setPlan(plan: Plan, warnings: Warning[]): void {
    this.plan = plan;
    this.warnings = warnings;
    if (this.live) { this.syncPlan(); this.requestRender(); }
  }

  setCamera(cam: Camera): void {
    const scaleChanged = cam.scale !== this.cam.scale;
    this.cam = cam;
    if (!this.live) return;
    this.applyCamera();
    if (scaleChanged) { this.drawSelection(); this.drawAoe(); this.drawMarquee(); }
    this.requestRender();
  }

  /** One ghost, several (a group being moved) or none. */
  setGhost(g: Ghost | Ghost[] | null): void {
    this.ghostStates = g === null ? [] : Array.isArray(g) ? g : [g];
    if (this.live) { this.syncGhost(); this.requestRender(); }
  }

  /** Selection rectangle over the tiles from a to b (inclusive), or none. */
  setMarquee(a: { tx: number; ty: number } | null, b?: { tx: number; ty: number }): void {
    this.marquee = a && b ? { x0: Math.min(a.tx, b.tx), y0: Math.min(a.ty, b.ty), x1: Math.max(a.tx, b.tx), y1: Math.max(a.ty, b.ty) } : null;
    this.drawMarquee();
    this.requestRender();
  }

  setShowGrid(on: boolean): void {
    this.showGrid = on;
    if (this.live) { this.applyCamera(); this.requestRender(); }
  }

  setPreviewTiles(tiles: { tx: number; ty: number }[], ok: boolean[]): void {
    const g = this.previewG.clear();
    let any = false;
    for (let i = 0; i < tiles.length; i++) if (ok[i]) { g.rect(tiles[i].tx * TILE, tiles[i].ty * TILE, TILE, TILE); any = true; }
    if (any) g.fill({ color: OK_COLOR, alpha: 0.35 });
    any = false;
    for (let i = 0; i < tiles.length; i++) if (!ok[i]) { g.rect(tiles[i].tx * TILE, tiles[i].ty * TILE, TILE, TILE); any = true; }
    if (any) g.fill({ color: BAD_COLOR, alpha: 0.4 });
    this.requestRender();
  }

  /** Flash tiles red for `ms` (a refused tap or stroke: feedback without Pencil hover). */
  flashTiles(tiles: [number, number][], ms = FLASH_MS): void {
    if (tiles.length === 0 || this.destroyed) return;
    this.flashes.push({ tiles, until: performance.now() + ms });
    this.drawFlashes();
  }

  private drawFlashes(): void {
    clearTimeout(this.flashTimer);
    const now = performance.now();
    this.flashes = this.flashes.filter((f) => f.until > now);
    const g = this.flashG.clear();
    for (const f of this.flashes) for (const [tx, ty] of f.tiles) g.rect(tx * TILE, ty * TILE, TILE, TILE);
    if (this.flashes.length) {
      g.fill({ color: BAD_COLOR, alpha: 0.5 });
      const next = Math.min(...this.flashes.map((f) => f.until));
      this.flashTimer = setTimeout(() => this.drawFlashes(), Math.max(0, next - now));
    }
    this.requestRender();
  }

  /** Zone kinds drawn for every placement (empty: only the selection's zones). */
  setAoeKinds(kinds: readonly AoeKind[]): void {
    this.aoeKinds = new Set(kinds);
    if (this.live) { this.drawAoe(); this.requestRender(); }
  }

  setSelection(uids: string[]): void {
    this.selection = uids;
    if (this.live) { this.drawAoe(); this.drawSelection(); this.requestRender(); }
  }

  /** PNG of the whole farm (no overlays or grid), maxW px wide. */
  async thumbnail(maxW: number): Promise<Blob> {
    await this.ready;
    const map = this.map;
    if (!map) throw new Error('thumbnail: no farm set');
    return toPng(this.snapshot(maxW / (map.width * TILE), false));
  }

  /**
   * The whole farm as a PNG, with or without the tile grid (never the overlays), at the largest whole scale (≤ 4
   * image px per game px) whose picture fits iPad Safari's canvas limit.
   */
  async exportPng(grid: boolean): Promise<Blob> {
    await this.ready;
    const map = this.map;
    if (!map) throw new Error('exportPng: no farm set');
    const area = map.width * map.height * TILE * TILE;
    let scale = 4;
    while (scale > 1 && area * scale * scale > MAX_CANVAS_PX) scale--;
    return toPng(this.snapshot(scale, grid));
  }

  /** The farm and its placements for the minimap, about maxPx on its longer side; null until the farm is shown. */
  minimapPicture(maxPx: number): HTMLCanvasElement | null {
    const map = this.map;
    if (!this.live || !map) return null;
    return this.snapshot(maxPx / (Math.max(map.width, map.height) * TILE), false);
  }

  /** Renders the farm (backgrounds + placements, optionally the grid; no overlays) off screen. */
  private snapshot(resolution: number, withGrid: boolean): HTMLCanvasElement {
    const map = this.map!;
    const w = map.width * TILE, h = map.height * TILE;
    const overlay = this.overlay.visible, grid = this.grid.visible, gridA = this.grid.alpha;
    this.overlay.visible = false;
    this.grid.visible = withGrid;
    this.grid.alpha = EXPORT_GRID_ALPHA;
    const extract = (x: number, y: number, fw: number, fh: number) => this.app.renderer.extract.canvas({
      target: this.content, frame: new Rectangle(x, y, fw, fh), resolution, antialias: false,
    }) as HTMLCanvasElement;
    try {
      if (Math.max(w, h) * resolution <= EXPORT_CHUNK_PX) return extract(0, 0, w, h);
      // Large pictures: render in pieces that fit a GPU texture, put together on a 2D canvas.
      const out = document.createElement('canvas');
      out.width = Math.round(w * resolution);
      out.height = Math.round(h * resolution);
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('snapshot: no 2D context');
      ctx.imageSmoothingEnabled = false;
      const step = Math.max(TILE, Math.floor(EXPORT_CHUNK_PX / resolution / TILE) * TILE);
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const piece = extract(x, y, Math.min(step, w - x), Math.min(step, h - y));
          ctx.drawImage(piece, Math.round(x * resolution), Math.round(y * resolution));
          piece.width = piece.height = 0; // free it now (Safari keeps canvas memory until collected)
        }
      }
      return out;
    } finally {
      this.overlay.visible = overlay;
      this.grid.visible = grid;
      this.grid.alpha = gridA;
      this.requestRender();
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.live = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.flashTimer);
    this.resizeObserver.disconnect();
    // Runs whether or not initialisation succeeded, so a failed init never leaks the app.
    void this.ready.catch(() => undefined).finally(() => {
      try {
        this.app.destroy({ removeView: false }, { children: true, texture: false, context: true });
      } catch (e) {
        console.warn('Scene: app.destroy failed', e);
      }
      for (const t of this.frames.values()) t.destroy();
      for (const s of this.sources.values()) s.destroy();
      for (const t of this.bgTextures) t.destroy(true);
      this.badgeCtx.destroy();
    });
  }

  /** Number of placement nodes currently in the scene (debug / tests). */
  get placementCount(): number { return this.entries.size; }

  get camera(): Camera { return this.cam; }

  /** Source rect "x,y" of a connected placement's drawn piece (debug / tests); undefined for anything else. */
  pieceOf(uid: string): string | undefined {
    const e = this.entries.get(uid);
    if (!e?.piece) return undefined;
    const [, x, y] = e.piece.split('|');
    return `${x},${y}`;
  }

  // --- internals ---

  private requestRender(): void {
    if (this.raf || !this.live) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.live) this.app.render();
    });
  }

  private applyCamera(): void {
    const { x, y, scale } = this.cam;
    this.world.scale.set(scale);
    this.world.position.set(-x * scale, -y * scale);
    this.grid.visible = this.showGrid;
    this.grid.alpha = gridAlpha(scale);
  }

  private frame(ref: SpriteRef): Texture {
    const key = `${ref.texture}|${ref.x}|${ref.y}|${ref.w}|${ref.h}`;
    let t = this.frames.get(key);
    if (!t) {
      const source = this.sources.get(ref.texture);
      if (!source) return Texture.EMPTY;
      t = new Texture({ source, frame: new Rectangle(ref.x, ref.y, ref.w, ref.h) });
      this.frames.set(key, t);
    }
    return t;
  }

  /** Puts the sprite with its underlays and overlays (in draw order) into `node`, reusing child sprites. */
  private fillNode(node: Container, ref: SpriteRef, tint: number): void {
    let i = 0;
    const put = (r: SpriteRef) => {
      if (r.underlays) for (const u of r.underlays) put(u);
      let s = node.children[i] as Sprite | undefined;
      if (!s) { s = new Sprite(); node.addChild(s); }
      s.texture = this.frame(r);
      // Mirrored in place: scale -1 about the rect's right edge.
      s.scale.x = r.flipX ? -1 : 1;
      s.position.set(r.flipX ? r.offsetX + r.w : r.offsetX, r.offsetY);
      s.tint = r.tint === undefined ? tint : tint === 0xffffff ? r.tint : multiplyColor(parseInt(r.tint.slice(1), 16), tint);
      i++;
      if (r.overlays) for (const o of r.overlays) put(o);
    };
    put(ref);
    while (node.children.length > i) node.children[node.children.length - 1].destroy();
  }

  /** One sprite per Front row, framed from the baked image, so each row sorts with the placements (frontZ). */
  private buildFrontRows(map: FarmMap, src: ImageSource | null): void {
    for (const s of this.frontRows) { s.texture.destroy(); s.destroy(); }
    this.frontRows.length = 0;
    if (!src) return;
    this.bgTextures.push(new Texture({ source: src })); // owns the source: destroyed with the other backgrounds
    for (const row of map.frontRows) {
      const s = new Sprite(new Texture({ source: src, frame: new Rectangle(0, row * TILE, map.width * TILE, TILE) }));
      s.position.set(0, row * TILE);
      s.zIndex = frontZ(row);
      this.main.addChild(s);
      this.frontRows.push(s);
    }
  }

  private buildBushes(map: FarmMap, season: Season): void {
    for (const b of this.bushes) b.destroy({ children: true });
    this.bushes.length = 0;
    for (const b of map.permanentBushes) {
      const spec = bushSprite(b.size, season);
      if (!spec) continue;
      const node = new Container();
      this.fillNode(node, spec.ref, 0xffffff);
      node.position.set(b.x * TILE, b.y * TILE);
      node.zIndex = mainZ(b.y + 1, b.x, 0);
      this.main.addChild(node);
      this.bushes.push(node);
    }
  }

  private buildGrid(map: FarmMap): void {
    const g = this.grid.clear();
    const w = map.width * TILE, h = map.height * TILE;
    for (let x = 0; x <= map.width; x++) g.moveTo(x * TILE, 0).lineTo(x * TILE, h);
    for (let y = 0; y <= map.height; y++) g.moveTo(0, y * TILE).lineTo(w, y * TILE);
    g.stroke({ width: 1, color: 0x000000, alpha: 1, pixelLine: true });
  }

  private syncPlan(): void {
    const plan = this.plan!;
    const seen = this.seen;
    seen.clear();
    const placements = plan.placements;
    for (let idx = 0; idx < placements.length; idx++) {
      const p = placements[idx];
      const item = this.items.get(p.itemId);
      if (!item) continue;
      let e = this.entries.get(p.uid);
      if (e && e.item !== item) { this.unlink(e); e.node.destroy({ children: true }); e = undefined; }
      if (!e) {
        const node = new Container();
        // Connected pieces are chosen below, once every neighbour is known.
        if (!isConnected(item)) this.fillNode(node, spriteRefs(item, this.season), 0xffffff);
        node.position.set(p.x * TILE, p.y * TILE);
        (item.layer === 'ground' ? this.ground : this.main).addChild(node);
        e = { uid: p.uid, item, x: p.x, y: p.y, node, piece: '' };
        this.entries.set(p.uid, e);
        this.link(e);
      } else if (e.x !== p.x || e.y !== p.y) {
        this.unlink(e);
        e.x = p.x; e.y = p.y;
        e.node.position.set(p.x * TILE, p.y * TILE);
        this.link(e);
      }
      const z = item.layer === 'ground' ? groundZ(idx) : mainZ(p.y + item.footprint.h, p.x, idx + 1);
      if (e.node.zIndex !== z) e.node.zIndex = z;
      seen.add(p.uid);
    }
    for (const [uid, e] of this.entries) {
      if (!seen.has(uid)) { this.unlink(e); e.node.destroy({ children: true }); this.entries.delete(uid); }
    }
    this.redrawDirty();
    this.drawBadges();
    this.drawAoe();
    this.drawSelection();
  }

  /** Registers a connected entry at its tile and marks the tile and its neighbours for a new piece. */
  private link(e: Entry): void {
    const byTile = this.connected.get(e.item.kind);
    if (!byTile) return;
    byTile.set(tkey(e.x, e.y), e);
    this.markAround(e.item.kind, e.x, e.y);
  }

  private unlink(e: Entry): void {
    const byTile = this.connected.get(e.item.kind);
    if (!byTile) return;
    const k = tkey(e.x, e.y);
    if (byTile.get(k) === e) byTile.delete(k);
    this.markAround(e.item.kind, e.x, e.y);
  }

  private markAround(kind: string, x: number, y: number): void {
    const d = this.dirty.get(kind)!;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) d.add(tkey(x + dx, y + dy));
  }

  /** Re-chooses the piece of every connected entry on a dirty tile (only changed placements and their neighbours). */
  private redrawDirty(): void {
    for (const [kind, tiles] of this.dirty) {
      const byTile = this.connected.get(kind)!;
      for (const k of tiles) { const e = byTile.get(k); if (e) this.drawPiece(e); }
      tiles.clear();
    }
  }

  /** Draws a connected entry's piece from its current neighbours (refills only when the piece changes). */
  private drawPiece(e: Entry): void {
    const byTile = this.connected.get(e.item.kind)!;
    const map = this.map;
    const at: NeighbourAt = (dx, dy) => {
      const x = e.x + dx, y = e.y + dy;
      if (map && !isTileOnMap(map, x, y)) return 'offMap';
      return byTile.get(tkey(x, y))?.item;
    };
    const ref = connectedSprite(e.item, spriteRefs(e.item, this.season), at, e.uid) ?? spriteRefs(e.item, this.season);
    const key = pieceKey(ref);
    if (key === e.piece) return;
    e.piece = key;
    this.fillNode(e.node, ref, 0xffffff);
  }

  private drawBadges(): void {
    const uids = new Set<string>();
    for (const w of this.warnings) {
      if ('uids' in w) for (const u of w.uids) uids.add(u); else uids.add(w.uid);
    }
    let i = 0;
    for (const uid of uids) {
      const e = this.entries.get(uid);
      if (!e) continue;
      let b = this.badges.children[i] as Graphics | undefined;
      if (!b) { b = new Graphics(this.badgeCtx); this.badges.addChild(b); }
      b.visible = true;
      b.position.set((e.x + e.item.footprint.w) * TILE - 4, e.y * TILE + 4);
      i++;
    }
    for (let j = i; j < this.badges.children.length; j++) this.badges.children[j].visible = false;
  }

  /**
   * Zones of the selected placements, plus every placement's zones of the kinds turned on (setAoeKinds). Sprinkler coverage is filled blue;
   * scarecrow, bee house and Junimo hut zones get a light wash and the outline of their union in their own colour,
   * so overlapping kinds stay readable. With every zone shown, coverage gaps are marked too: tilled soil no sprinkler
   * reaches (once the plan has a sprinkler) and crops no scarecrow covers (once it has a scarecrow).
   */
  private drawAoe(): void {
    const g = this.aoeG.clear();
    const gap = this.gapG.clear();
    const map = this.map;
    if (!map) return;
    const zones = new Map<AoeKind, Set<number>>();
    const add = (e: Entry) => {
      const kind = aoeKind(e.item);
      if (!kind) return;
      let set = zones.get(kind);
      if (!set) zones.set(kind, set = new Set());
      for (const [tx, ty] of aoeTiles(e.item, e.x, e.y, map)) set.add(ty * STRIDE + tx);
    };
    const shown = this.aoeKinds;
    if (shown.size) for (const e of this.entries.values()) { const k = aoeKind(e.item); if (k && shown.has(k)) add(e); }
    for (const uid of this.selection) {
      const e = this.entries.get(uid);
      const k = e && aoeKind(e.item);
      if (e && k && !shown.has(k)) add(e); // already drawn when its kind is on
    }
    const line = 3 / this.cam.scale;
    for (const [kind, tiles] of zones) {
      if (tiles.size === 0) continue;
      const color = AOE_COLORS[kind];
      for (const k of tiles) g.rect((k % STRIDE) * TILE, Math.floor(k / STRIDE) * TILE, TILE, TILE);
      g.fill({ color, alpha: kind === 'water' ? 0.3 : 0.22 });
      if (kind !== 'water') {
        // A dark casing under the coloured line keeps the border readable on sand, grass and water alike.
        outline(g, tiles);
        g.stroke({ width: line * 2.2, color: 0x1a1020, alpha: 0.7 });
        outline(g, tiles);
        g.stroke({ width: line, color, alpha: 1 });
      }
    }
    // Gaps only for kinds shown farm-wide: a selected sprinkler alone says nothing about the rest of the field.
    const water = shown.has('water') ? zones.get('water') : undefined;
    const crows = shown.has('scarecrow') ? zones.get('scarecrow') : undefined;
    let dry = false, bare = false;
    for (const e of this.entries.values()) {
      const k = e.y * STRIDE + e.x;
      if (water && e.item.kind === 'hoedirt' && !water.has(k)) {
        gap.rect(e.x * TILE + 3, e.y * TILE + 3, TILE - 6, TILE - 6);
        dry = true;
      }
    }
    if (dry) gap.stroke({ width: line, color: DRY_COLOR, alpha: 0.95 });
    for (const e of this.entries.values()) {
      if (crows && e.item.kind === 'crop' && !crows.has(e.y * STRIDE + e.x)) {
        const x = e.x * TILE, y = e.y * TILE;
        gap.poly([x + TILE - 8, y, x + TILE, y, x + TILE, y + 8]);
        bare = true;
      }
    }
    if (bare) gap.fill({ color: CROW_COLOR, alpha: 0.95 });
  }

  private drawMarquee(): void {
    const g = this.marqueeG.clear();
    const m = this.marquee;
    if (!m) return;
    const x = m.x0 * TILE, y = m.y0 * TILE, w = (m.x1 - m.x0 + 1) * TILE, h = (m.y1 - m.y0 + 1) * TILE;
    g.rect(x, y, w, h).fill({ color: MARQUEE_COLOR, alpha: 0.12 });
    g.rect(x, y, w, h).stroke({ width: 2 / this.cam.scale, color: MARQUEE_COLOR, alignment: 1 });
  }

  private drawSelection(): void {
    const g = this.selG.clear();
    const width = 2 / this.cam.scale;
    let any = false;
    for (const uid of this.selection) {
      const e = this.entries.get(uid);
      if (!e) continue;
      g.rect(e.x * TILE, e.y * TILE, e.item.footprint.w * TILE, e.item.footprint.h * TILE);
      any = true;
    }
    if (any) g.stroke({ width, color: SELECT_COLOR, alignment: 1 });
  }

  private syncGhost(): void {
    const aoe = this.ghostAoeG.clear();
    const bad = this.ghostBadG.clear();
    const map = this.map;
    const list = map ? this.ghostStates.filter((g) => this.items.has(g.itemId)) : [];
    this.ghost.visible = list.length > 0;
    while (this.ghost.children.length > list.length) this.ghost.children[this.ghost.children.length - 1].destroy({ children: true });
    let anyAoe = false, anyBad = false;
    list.forEach((g, i) => {
      const item = this.items.get(g.itemId)!;
      let node = this.ghost.children[i] as Container | undefined;
      if (!node) { node = new Container(); this.ghost.addChild(node); }
      this.fillNode(node, spriteRefs(item, this.season), g.check.ok ? 0xffffff : GHOST_BAD_TINT);
      node.position.set(g.tx * TILE, g.ty * TILE);
      for (const [tx, ty] of aoeTiles(item, g.tx, g.ty, map!)) { aoe.rect(tx * TILE, ty * TILE, TILE, TILE); anyAoe = true; }
      for (const [tx, ty] of g.check.badTiles) { bad.rect(tx * TILE, ty * TILE, TILE, TILE); anyBad = true; }
    });
    if (anyAoe) aoe.fill({ color: AOE_COLOR, alpha: 0.3 });
    if (anyBad) bad.fill({ color: BAD_COLOR, alpha: 0.45 });
  }
}

/** Adds the outline of a tile set (keys y * STRIDE + x) to g's path: every tile edge with no tile of the set beyond it. */
function outline(g: Graphics, tiles: Set<number>): void {
  for (const k of tiles) {
    const px = (k % STRIDE) * TILE, py = Math.floor(k / STRIDE) * TILE;
    if (!tiles.has(k - STRIDE)) g.moveTo(px, py).lineTo(px + TILE, py);
    if (!tiles.has(k + STRIDE)) g.moveTo(px, py + TILE).lineTo(px + TILE, py + TILE);
    if (!tiles.has(k - 1)) g.moveTo(px, py).lineTo(px, py + TILE);
    if (!tiles.has(k + 1)) g.moveTo(px + TILE, py).lineTo(px + TILE, py + TILE);
  }
}
