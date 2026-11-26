/**
 * Pixi scene: one Application per canvas, rendered on demand (only after a change), nearest-neighbour textures.
 * Draw order: `below` PNG, ground placements, main placements + permanent map bushes depth-sorted by footprint
 * bottom y (then x, then plan order), `above` PNG, grid (scale >= 2), overlays (AOE, preview tiles, ghost,
 * refused-tile flash, warning badges, selection outline).
 * Sprites are kept per placement uid and reused across setPlan calls; textures are cached per source rect.
 */
import { Application, Container, Graphics, GraphicsContext, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { TILE, type Camera } from '../../core/grid/camera';
import { assetUrl } from '../data/load';
import type { Catalog, CatalogItem, FarmMap, Season, SpriteRef } from '../data/types';
import type { Plan } from '../plan/model';
import { aoeTiles } from '../rules/aoe';
import { groundZ, mainZ, STRIDE } from './depth';
import type { PlacementCheck } from '../rules/check';
import type { Warning } from '../rules/warnings';

export interface Ghost { itemId: string; tx: number; ty: number; check: PlacementCheck }

const SEASON_INDEX: Record<Season, number> = { spring: 0, summer: 1, fall: 2, winter: 3 };
const BUSH_TEXTURE = 'game-data/stardew/textures/TileSheets/bushes.png';
const GRID_MIN_SCALE = 2;

const AOE_COLOR = 0x3fa9f5;
const BAD_COLOR = 0xff2020;
const OK_COLOR = 0x40e040;
const GHOST_BAD_TINT = 0xff7070;
const FLASH_MS = 400;
const SELECT_COLOR = 0xfff27a;

interface Entry { uid: string; item: CatalogItem; x: number; y: number; node: Container }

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
  private readonly grid = new Graphics();
  private readonly overlay = new Container();
  private readonly aoeG = new Graphics();
  private readonly previewG = new Graphics();
  private readonly ghost = new Container();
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
  private readonly seen = new Set<string>();
  private ghostState: Ghost | null = null;
  private showAllAoe = false;
  private selection: string | null = null;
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
    this.overlay.addChild(this.aoeG, this.previewG, this.ghostAoeG, this.ghost, this.ghostBadG, this.flashG, this.badges, this.selG);
    this.world.addChild(this.content);

    const textures = new Set<string>([BUSH_TEXTURE]);
    const addRef = (r: SpriteRef) => { textures.add(r.texture); r.overlays?.forEach(addRef); };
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
    const [below, above] = await Promise.all([tryLoadImageSource(bg.below), tryLoadImageSource(bg.above)]);
    if (this.destroyed || token !== this.farmToken) { below?.destroy(); above?.destroy(); return; }

    const oldBg = this.bgTextures;
    this.bgTextures = [below, above].filter((src): src is ImageSource => src !== null).map((source) => new Texture({ source }));
    this.below.texture = below ? this.bgTextures[0] : Texture.EMPTY;
    this.above.texture = above ? this.bgTextures[this.bgTextures.length - 1] : Texture.EMPTY;
    for (const t of oldBg) t.destroy(true);

    const seasonChanged = season !== this.season;
    this.map = map;
    this.season = season;
    if (seasonChanged) for (const e of this.entries.values()) this.fillNode(e.node, spriteRefs(e.item, season), 0xffffff);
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
    if (scaleChanged) this.drawSelection();
    this.requestRender();
  }

  setGhost(g: Ghost | null): void {
    this.ghostState = g;
    if (this.live) { this.syncGhost(); this.requestRender(); }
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

  setShowAllAoe(on: boolean): void {
    this.showAllAoe = on;
    if (this.live) { this.drawAoe(); this.requestRender(); }
  }

  setSelection(uid: string | null): void {
    this.selection = uid;
    if (this.live) { this.drawAoe(); this.drawSelection(); this.requestRender(); }
  }

  /** PNG of the whole farm (no overlays or grid), maxW px wide. */
  async thumbnail(maxW: number): Promise<Blob> {
    await this.ready;
    const map = this.map;
    if (!map) throw new Error('thumbnail: no farm set');
    const w = map.width * TILE, h = map.height * TILE;
    const overlay = this.overlay.visible, grid = this.grid.visible;
    this.overlay.visible = false;
    this.grid.visible = false;
    try {
      const canvas = this.app.renderer.extract.canvas({
        target: this.content, frame: new Rectangle(0, 0, w, h), resolution: maxW / w, antialias: false,
      }) as HTMLCanvasElement;
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('thumbnail: toBlob failed'))), 'image/png'));
    } finally {
      this.overlay.visible = overlay;
      this.grid.visible = grid;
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
    this.grid.visible = scale >= GRID_MIN_SCALE;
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

  /** Puts the sprite and its overlays (in order) into `node`, reusing child sprites. */
  private fillNode(node: Container, ref: SpriteRef, tint: number): void {
    let i = 0;
    const put = (r: SpriteRef) => {
      let s = node.children[i] as Sprite | undefined;
      if (!s) { s = new Sprite(); node.addChild(s); }
      s.texture = this.frame(r);
      s.position.set(r.offsetX, r.offsetY);
      s.tint = r.tint === undefined ? tint : tint === 0xffffff ? r.tint : multiplyColor(parseInt(r.tint.slice(1), 16), tint);
      i++;
      if (r.overlays) for (const o of r.overlays) put(o);
    };
    put(ref);
    while (node.children.length > i) node.children[node.children.length - 1].destroy();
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
    g.stroke({ width: 1, color: 0x000000, alpha: 0.18, pixelLine: true });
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
      if (e && e.item !== item) { e.node.destroy({ children: true }); e = undefined; }
      if (!e) {
        const node = new Container();
        this.fillNode(node, spriteRefs(item, this.season), 0xffffff);
        node.position.set(p.x * TILE, p.y * TILE);
        (item.layer === 'ground' ? this.ground : this.main).addChild(node);
        e = { uid: p.uid, item, x: p.x, y: p.y, node };
        this.entries.set(p.uid, e);
      } else if (e.x !== p.x || e.y !== p.y) {
        e.x = p.x; e.y = p.y;
        e.node.position.set(p.x * TILE, p.y * TILE);
      }
      const z = item.layer === 'ground' ? groundZ(idx) : mainZ(p.y + item.footprint.h, p.x, idx + 1);
      if (e.node.zIndex !== z) e.node.zIndex = z;
      seen.add(p.uid);
    }
    for (const [uid, e] of this.entries) {
      if (!seen.has(uid)) { e.node.destroy({ children: true }); this.entries.delete(uid); }
    }
    this.drawBadges();
    this.drawAoe();
    this.drawSelection();
  }

  private drawBadges(): void {
    const uids = new Set<string>();
    for (const w of this.warnings) {
      if (w.kind === 'onePerFarm') for (const u of w.uids) uids.add(u); else uids.add(w.uid);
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

  private drawAoe(): void {
    const g = this.aoeG.clear();
    const map = this.map;
    if (!map) return;
    const tiles = new Set<number>();
    const add = (item: CatalogItem, p: { x: number; y: number }) => {
      for (const [tx, ty] of aoeTiles(item, p.x, p.y, map)) tiles.add(ty * STRIDE + tx);
    };
    if (this.showAllAoe) {
      for (const e of this.entries.values()) if (e.item.aoe) add(e.item, e);
    } else if (this.selection) {
      const e = this.entries.get(this.selection);
      if (e?.item.aoe) add(e.item, e);
    }
    if (tiles.size === 0) return;
    for (const k of tiles) g.rect((k % STRIDE) * TILE, Math.floor(k / STRIDE) * TILE, TILE, TILE);
    g.fill({ color: AOE_COLOR, alpha: 0.3 });
  }

  private drawSelection(): void {
    const g = this.selG.clear();
    const e = this.selection ? this.entries.get(this.selection) : undefined;
    if (!e) return;
    const width = 2 / this.cam.scale;
    g.rect(e.x * TILE, e.y * TILE, e.item.footprint.w * TILE, e.item.footprint.h * TILE)
      .stroke({ width, color: SELECT_COLOR, alignment: 1 });
  }

  private syncGhost(): void {
    const g = this.ghostState;
    const item = g ? this.items.get(g.itemId) : undefined;
    const aoe = this.ghostAoeG.clear();
    const bad = this.ghostBadG.clear();
    if (!g || !item || !this.map) { this.ghost.visible = false; return; }
    this.ghost.visible = true;
    this.fillNode(this.ghost, spriteRefs(item, this.season), g.check.ok ? 0xffffff : GHOST_BAD_TINT);
    this.ghost.position.set(g.tx * TILE, g.ty * TILE);
    const tiles = aoeTiles(item, g.tx, g.ty, this.map);
    if (tiles.length) {
      for (const [tx, ty] of tiles) aoe.rect(tx * TILE, ty * TILE, TILE, TILE);
      aoe.fill({ color: AOE_COLOR, alpha: 0.3 });
    }
    if (g.check.badTiles.length) {
      for (const [tx, ty] of g.check.badTiles) bad.rect(tx * TILE, ty * TILE, TILE, TILE);
      bad.fill({ color: BAD_COLOR, alpha: 0.45 });
    }
  }
}
