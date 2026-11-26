/**
 * Minimap on a 2D canvas: the farm background (below + above, nearest-neighbour), one dot per placement at its
 * footprint top-left tile, and the camera's view rectangle. Pointer down/drag reports the world px under it.
 */
import { TILE, type Camera } from '../../core/grid/camera';
import { assetUrl } from '../data/load';
import type { FarmMap, Season } from '../data/types';
import type { Plan } from '../plan/model';

interface State { map: FarmMap; season: Season; plan: Plan; cam: Camera; view: { w: number; h: number } }

export class Minimap {
  private readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly images = new Map<string, HTMLImageElement>();
  private state: State | null = null;
  private jump: ((worldX: number, worldY: number) => void) | null = null;
  private dragging = false;

  constructor(el: HTMLCanvasElement) {
    this.el = el;
    this.ctx = el.getContext('2d')!;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
      this.report(e);
    });
    el.addEventListener('pointermove', (e) => { if (this.dragging) this.report(e); });
    const end = () => { this.dragging = false; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  update(map: FarmMap, season: Season, plan: Plan, cam: Camera, view: { w: number; h: number }): void {
    this.state = { map, season, plan, cam, view };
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

  private image(rel: string): HTMLImageElement | null {
    let img = this.images.get(rel);
    if (!img) {
      img = new Image();
      img.onload = () => this.draw();
      img.src = assetUrl(rel);
      this.images.set(rel, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private draw(): void {
    const s = this.state;
    if (!s) return;
    const ctx = this.ctx;
    const { scale, ox, oy, w, h } = this.layout(s.map);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, this.el.width, this.el.height);
    const bg = s.map.backgrounds[s.season];
    for (const rel of [bg.below, bg.above]) {
      const img = this.image(rel);
      if (img) ctx.drawImage(img, ox, oy, w * scale, h * scale);
    }
    const dot = Math.max(1, TILE * scale);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const p of s.plan.placements) ctx.fillRect(ox + p.x * TILE * scale, oy + p.y * TILE * scale, dot, dot);
    const { x, y, scale: cs } = s.cam;
    ctx.strokeStyle = '#fff27a';
    ctx.lineWidth = Math.max(1, this.el.width / 160);
    ctx.strokeRect(ox + x * scale, oy + y * scale, (s.view.w / cs) * scale, (s.view.h / cs) * scale);
  }
}
