/**
 * Minimap on a 2D canvas: a small render of the farm with its placements (setPicture, from the scene), and until
 * one arrives the bare farm background with a dot per placement; then the camera's view rectangle.
 * Pointer down/drag reports the world px under it.
 */
import { TILE, type Camera } from '../../core/grid/camera';
import { assetUrl } from '../data/load';
import type { FarmMap, Season } from '../data/types';
import type { Plan } from '../plan/model';

interface State { map: FarmMap; season: Season; plan: Plan; cam: Camera; view: { w: number; h: number } }

export class Minimap {
  private readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** Only the current farm + season pair (below, above); older images are released. */
  private images = new Map<string, HTMLImageElement>();
  private readonly controller = new AbortController();
  private state: State | null = null;
  private jump: ((worldX: number, worldY: number) => void) | null = null;
  private dragging = false;
  /** The scene's render of the farm, for the farm + season it was made for. */
  private picture: { key: string; canvas: HTMLCanvasElement } | null = null;

  constructor(el: HTMLCanvasElement) {
    this.el = el;
    this.ctx = el.getContext('2d')!;
    el.style.touchAction = 'none';
    const opts = { signal: this.controller.signal };
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone (or synthetic) */ }
      this.report(e);
    }, opts);
    el.addEventListener('pointermove', (e) => { if (this.dragging) this.report(e); }, opts);
    const end = () => { this.dragging = false; };
    el.addEventListener('pointerup', end, opts);
    el.addEventListener('pointercancel', end, opts);
  }

  update(map: FarmMap, season: Season, plan: Plan, cam: Camera, view: { w: number; h: number }): void {
    this.state = { map, season, plan, cam, view };
    const bg = map.backgrounds[season];
    if (!this.images.has(bg.below) || !this.images.has(bg.front) || !this.images.has(bg.above)) {
      const keep = new Map<string, HTMLImageElement>();
      for (const rel of [bg.below, bg.front, bg.above]) keep.set(rel, this.images.get(rel) ?? this.loadImage(rel));
      for (const [rel, img] of this.images) if (!keep.has(rel)) releaseImage(img);
      this.images = keep;
    }
    this.draw();
  }

  /** Removes the pointer listeners and releases the background images. */
  destroy(): void {
    this.controller.abort();
    for (const img of this.images.values()) releaseImage(img);
    this.images.clear();
    this.state = null;
    this.jump = null;
    this.picture = null;
  }

  /** A render of the whole farm (null: none). Ignored while it is for another farm or season. */
  setPicture(canvas: HTMLCanvasElement | null, map: FarmMap, season: Season): void {
    this.picture = canvas ? { key: `${map.id}/${season}`, canvas } : null;
    this.draw();
  }

  onJump(cb: (worldX: number, worldY: number) => void): void {
    this.jump = cb;
  }

  /** scale = minimap backing px per world px; the farm is centred in the canvas. */
  private layout(map: FarmMap) {
    const w = map.width * TILE, h = map.height * TILE;
    const scale = Math.min(this.el.width / w, this.el.height / h);
    return { scale, ox: (this.el.width - w * scale) / 2, oy: (this.el.height - h * scale) / 2, w, h };
  }

  private report(e: PointerEvent): void {
    if (!this.state || !this.jump) return;
    const r = this.el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const px = ((e.clientX - r.left) / r.width) * this.el.width;
    const py = ((e.clientY - r.top) / r.height) * this.el.height;
    const { scale, ox, oy, w, h } = this.layout(this.state.map);
    const wx = Math.min(w, Math.max(0, (px - ox) / scale));
    const wy = Math.min(h, Math.max(0, (py - oy) / scale));
    this.jump(wx, wy);
  }

  private loadImage(rel: string): HTMLImageElement {
    const img = new Image();
    img.onload = () => { if (this.images.get(rel) === img) this.draw(); };
    img.src = assetUrl(rel);
    return img;
  }

  private image(rel: string): HTMLImageElement | null {
    const img = this.images.get(rel);
    return img && img.complete && img.naturalWidth > 0 ? img : null;
  }

  private draw(): void {
    const s = this.state;
    if (!s) return;
    const ctx = this.ctx;
    const { scale, ox, oy, w, h } = this.layout(s.map);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.el.width, this.el.height);
    const pic = this.picture?.key === `${s.map.id}/${s.season}` ? this.picture.canvas : null;
    if (pic) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(pic, ox, oy, w * scale, h * scale);
      ctx.imageSmoothingEnabled = false;
    } else {
      const bg = s.map.backgrounds[s.season];
      for (const rel of [bg.below, bg.front, bg.above]) {
        const img = this.image(rel);
        if (img) ctx.drawImage(img, ox, oy, w * scale, h * scale);
      }
      const dot = Math.max(1, TILE * scale);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const p of s.plan.placements) ctx.fillRect(ox + p.x * TILE * scale, oy + p.y * TILE * scale, dot, dot);
    }
    const { x, y, scale: cs } = s.cam;
    ctx.strokeStyle = '#fff27a';
    ctx.lineWidth = Math.max(1, this.el.width / 160);
    ctx.strokeRect(ox + x * scale, oy + y * scale, (s.view.w / cs) * scale, (s.view.h / cs) * scale);
  }
}

/** Drops the decoded bitmap (Safari frees it once no element references the data). */
function releaseImage(img: HTMLImageElement): void {
  img.onload = null;
  img.removeAttribute('src');
}
