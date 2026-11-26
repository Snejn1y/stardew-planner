import { screenToTile, TILE, type Camera } from '../grid/camera';
import { tileLine, tileRect, type TilePos } from './stroke';

export type ToolMode = 'paint' | 'rect' | 'pan' | 'select' | 'erase' | 'pick';

/**
 * `strokeDrag`: once per stroke, after strokeStart, when the pointer has moved at least dragThreshold() from where it
 * went down. Until then the stroke may still be a tap with a little wobble (it can already have crossed a tile edge).
 * `pan`: dx/dy is how far the camera moves, in screen px (consumer: cam.x += dx / cam.scale).
 * Dragging the content right therefore emits a negative dx; edge auto-scroll near the right edge a positive one.
 * `zoom`: multiply the scale by `factor`, keeping the screen point (sx, sy) fixed.
 * `marquee`: select mode, the pointer moved TOUCH_SLOP_PX from where it went down: a selection rectangle from tile a
 * (down) to tile b (now), sent again whenever b changes; `marqueeEnd` on release with the final corners,
 * `marqueeCancel` when it is dropped (cancel, a second finger, a pen taking over). A select-mode release that never
 * moved that far is a `tap`.
 */
export type InputAction =
  | { type: 'hover'; tx: number; ty: number }
  | { type: 'strokeStart' } | { type: 'strokeTiles'; tiles: TilePos[] } | { type: 'strokeDrag' } | { type: 'strokeEnd' } | { type: 'strokeCancel' }
  | { type: 'rectPreview'; tiles: TilePos[] }
  | { type: 'tap'; tx: number; ty: number }
  | { type: 'marquee'; a: TilePos; b: TilePos } | { type: 'marqueeEnd'; a: TilePos; b: TilePos } | { type: 'marqueeCancel' }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'zoom'; factor: number; sx: number; sy: number };

export interface ControllerOptions {
  getCamera(): Camera;
  getMode(): ToolMode;
  /** View size in screen px, for edge auto-scroll. */
  getViewSize(): { w: number; h: number };
  now?: () => number;
  /**
   * Receives every action. The consumer must apply `pan` (and `zoom`) to the camera synchronously, before
   * returning: edge auto-scroll re-reads getCamera() right after emitting a pan to extend the stroke.
   */
  emit(a: InputAction): void;
}

/** clientX/clientY are view-local screen px. */
export interface PointerLike { pointerId: number; pointerType: 'pen' | 'touch' | 'mouse'; clientX: number; clientY: number; button: number; buttons: number }

export const TOUCH_DEFER_MS = 120;
export const TOUCH_SLOP_PX = 6;
export const PALM_MS = 500;
export const EDGE_PX = 40;
export const EDGE_SPEED = 600; // screen px per second
export const DRAG_MIN_PX = 10;

/** How far (screen px) a stroke's pointer must move from its down point to count as a drag: 10 px or half a tile. */
export const dragThreshold = (cam: Camera): number => Math.max(DRAG_MIN_PX, (TILE * cam.scale) / 2);

interface Pt { x: number; y: number }

interface StrokeGesture {
  kind: 'stroke';
  id: number;
  touch: boolean;
  rect: boolean;
  /** false while a touch stroke is still deferred. */
  started: boolean;
  /** The pointer has moved dragThreshold() from the down point (strokeDrag sent, or due at start). */
  dragged: boolean;
  downTime: number;
  down: Pt;
  last: Pt;
  startTile: TilePos;
  lastTile: TilePos;
  seen: Set<string>;
  buffer: TilePos[];
  edgeTime: number | null;
}

type Gesture =
  | { kind: 'none' }
  | StrokeGesture
  | { kind: 'drag'; id: number; touch: boolean; last: Pt }
  | { kind: 'tap'; id: number; touch: boolean; down: Pt; tile: TilePos }
  | { kind: 'marquee'; id: number; touch: boolean; a: TilePos; b: TilePos }
  | { kind: 'pinch'; ids: [number, number] }
  /** A pinch lost a finger: ignore the remaining touches until all are up. */
  | { kind: 'pinchEnding' };

const NONE: Gesture = { kind: 'none' };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const pos = (e: PointerLike): Pt => ({ x: e.clientX, y: e.clientY });

export class InputController {
  private g: Gesture = NONE;
  private readonly now: () => number;
  /** Live (non-palm) touch pointers and their latest positions. */
  private readonly touches = new Map<number, Pt>();
  /** Touch pointers rejected as palm; they stay ignored until lifted. */
  private readonly ignored = new Set<number>();
  private readonly pens = new Set<number>();
  private penUpTime = -Infinity;
  private space = false;

  constructor(private readonly opts: ControllerOptions) {
    this.now = opts.now ?? (() => performance.now());
  }

  pointerDown(e: PointerLike): void {
    const now = this.now();
    if (e.pointerType === 'touch') return this.touchDown(e, now);
    if (e.pointerType === 'pen') {
      const g = this.g;
      // A different pen id while a pen gesture is live: its up was lost. Drop the stale gesture.
      if ('id' in g && !g.touch && g.id !== e.pointerId && this.pens.has(g.id)) {
        this.pens.delete(g.id);
        this.abortGesture();
      }
      this.pens.add(e.pointerId);
      if (this.ownerIsTouch()) this.abortTouch();
    }
    if (this.g.kind !== 'none') return;
    if (e.pointerType === 'mouse') {
      if (e.button === 1 || (e.button === 0 && this.space)) return this.startDrag(e, false);
      if (e.button !== 0) return;
    }
    this.startToolGesture(e, false, now);
  }

  pointerMove(e: PointerLike): void {
    const now = this.now();
    const p = pos(e);
    if (e.pointerType === 'touch') {
      if (this.ignored.has(e.pointerId) || !this.touches.has(e.pointerId)) return;
      const prev = this.touches.get(e.pointerId)!;
      this.touches.set(e.pointerId, p);
      if (this.g.kind === 'pinch' && this.g.ids.includes(e.pointerId)) return this.pinchMove(e.pointerId, prev, p);
    }
    const g = this.g;
    if (!('id' in g) || g.id !== e.pointerId) {
      if (e.pointerType !== 'touch' && e.buttons === 0) {
        const { tx, ty } = screenToTile(this.opts.getCamera(), p.x, p.y);
        this.opts.emit({ type: 'hover', tx, ty });
      }
      return;
    }
    if (e.pointerType !== 'touch' && e.buttons === 0) return this.release(e, false); // the up was lost
    if (g.kind === 'drag') {
      this.emitPan(g.last.x - p.x, g.last.y - p.y);
      g.last = p;
    } else if (g.kind === 'tap') {
      if (dist(p, g.down) >= TOUCH_SLOP_PX) {
        const b = screenToTile(this.opts.getCamera(), p.x, p.y);
        this.g = { kind: 'marquee', id: g.id, touch: g.touch, a: g.tile, b };
        this.opts.emit({ type: 'marquee', a: g.tile, b });
      }
    } else if (g.kind === 'marquee') {
      const b = screenToTile(this.opts.getCamera(), p.x, p.y);
      if (b.tx !== g.b.tx || b.ty !== g.b.ty) {
        g.b = b;
        this.opts.emit({ type: 'marquee', a: g.a, b });
      }
    } else if (g.kind === 'stroke') {
      this.extend(g, p, now);
      this.edgeScroll(g, now);
    }
  }

  pointerUp(e: PointerLike): void {
    this.release(e, false);
  }

  pointerCancel(e: PointerLike): void {
    this.release(e, true);
  }

  wheel(e: { deltaY: number; clientX: number; clientY: number; ctrlKey: boolean }): void {
    this.opts.emit({ type: 'zoom', factor: Math.pow(1.1, -e.deltaY / 100), sx: e.clientX, sy: e.clientY });
  }

  key(e: { code: string; down: boolean }): void {
    if (e.code === 'Space') this.space = e.down;
  }

  /** Recover from lost events: cancel any active stroke and forget all pointer, palm and key state. */
  reset(): void {
    this.abortGesture();
    this.touches.clear();
    this.ignored.clear();
    this.pens.clear();
    this.penUpTime = -Infinity;
    this.space = false;
  }

  /** Call every animation frame: resolves deferred touch strokes and drives edge auto-scroll. */
  tick(nowMs?: number): void {
    const now = nowMs ?? this.now();
    const g = this.g;
    if (g.kind !== 'stroke') return;
    if (!g.started && now - g.downTime >= TOUCH_DEFER_MS) this.begin(g);
    this.edgeScroll(g, now);
  }

  // --- touch -------------------------------------------------------------

  private touchDown(e: PointerLike, now: number): void {
    const palm = this.pens.size > 0 || now < this.penUpTime + PALM_MS;
    const busyElsewhere = this.g.kind !== 'none' && !this.ownerIsTouch();
    if (palm || busyElsewhere) {
      this.ignored.add(e.pointerId);
      return;
    }
    this.touches.set(e.pointerId, pos(e));
    const g = this.g;
    if (g.kind === 'pinch' || g.kind === 'pinchEnding') return;
    if (g.kind === 'none') return this.startToolGesture(e, true, now);
    // A second finger: whatever the first one was doing becomes a pinch.
    if (g.kind === 'stroke' && g.started) this.opts.emit({ type: 'strokeCancel' });
    if (g.kind === 'marquee') this.opts.emit({ type: 'marqueeCancel' });
    const first = (g as { id: number }).id;
    this.g = { kind: 'pinch', ids: [first, e.pointerId] };
  }

  private pinchMove(id: number, prev: Pt, cur: Pt): void {
    if (this.g.kind !== 'pinch') return;
    const otherId = this.g.ids[0] === id ? this.g.ids[1] : this.g.ids[0];
    const other = this.touches.get(otherId)!;
    const pc = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
    const nc = { x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 };
    // Pan first so the world point under the old centroid lands under the new one, then zoom about it.
    this.emitPan(pc.x - nc.x, pc.y - nc.y);
    const d0 = dist(prev, other);
    const d1 = dist(cur, other);
    if (d0 > 0 && d1 > 0 && d1 !== d0) this.opts.emit({ type: 'zoom', factor: d1 / d0, sx: nc.x, sy: nc.y });
  }

  /** The pen came down: drop whatever the fingers were doing and treat them as palm. */
  private abortTouch(): void {
    this.abortGesture();
    for (const id of this.touches.keys()) this.ignored.add(id);
    this.touches.clear();
  }

  private abortGesture(): void {
    if (this.g.kind === 'stroke' && this.g.started) this.opts.emit({ type: 'strokeCancel' });
    if (this.g.kind === 'marquee') this.opts.emit({ type: 'marqueeCancel' });
    this.g = NONE;
  }

  private ownerIsTouch(): boolean {
    const g = this.g;
    return g.kind === 'pinch' || g.kind === 'pinchEnding' || ('touch' in g && g.touch);
  }

  // --- gestures ----------------------------------------------------------

  private startToolGesture(e: PointerLike, touch: boolean, now: number): void {
    const mode = this.opts.getMode();
    const p = pos(e);
    if (mode === 'pan') return this.startDrag(e, touch);
    const tile = screenToTile(this.opts.getCamera(), p.x, p.y);
    if (mode === 'select' || mode === 'pick') {
      this.g = { kind: 'tap', id: e.pointerId, touch, down: p, tile };
      return;
    }
    const g: StrokeGesture = {
      kind: 'stroke', id: e.pointerId, touch, rect: mode === 'rect', started: false, dragged: false,
      downTime: now, down: p, last: p, startTile: tile, lastTile: tile,
      seen: new Set(), buffer: [], edgeTime: null,
    };
    this.g = g;
    if (!g.rect) this.addTiles(g, [tile]);
    if (!touch) this.begin(g);
  }

  private startDrag(e: PointerLike, touch: boolean): void {
    this.g = { kind: 'drag', id: e.pointerId, touch, last: pos(e) };
  }

  /** Emit strokeStart plus everything buffered while the stroke was deferred. */
  private begin(g: StrokeGesture): void {
    g.started = true;
    this.opts.emit({ type: 'strokeStart' });
    if (g.dragged) this.opts.emit({ type: 'strokeDrag' });
    if (g.rect) this.emitRectPreview(g);
    else if (g.buffer.length) this.opts.emit({ type: 'strokeTiles', tiles: g.buffer });
    g.buffer = [];
  }

  /** Move the stroke's pointer to screen point p (re-reading the camera) and add the tiles crossed. */
  private extend(g: StrokeGesture, p: Pt, now: number): void {
    g.last = p;
    const tile = screenToTile(this.opts.getCamera(), p.x, p.y);
    const moved = tile.tx !== g.lastTile.tx || tile.ty !== g.lastTile.ty;
    const prevTile = g.lastTile;
    g.lastTile = tile;
    if (!g.dragged && dist(p, g.down) >= dragThreshold(this.opts.getCamera())) {
      g.dragged = true;
      if (g.started) this.opts.emit({ type: 'strokeDrag' });
    }
    if (!g.rect && moved) this.addTiles(g, tileLine(prevTile, tile));
    if (!g.started) {
      if (dist(p, g.down) >= TOUCH_SLOP_PX || now - g.downTime >= TOUCH_DEFER_MS) this.begin(g);
    } else if (g.rect && moved) {
      this.emitRectPreview(g);
    }
  }

  /** Dedupe against the whole stroke; emit (or buffer, while deferred) the new tiles. */
  private addTiles(g: StrokeGesture, tiles: TilePos[]): void {
    const fresh = tiles.filter((t) => {
      const k = `${t.tx},${t.ty}`;
      if (g.seen.has(k)) return false;
      g.seen.add(k);
      return true;
    });
    if (!fresh.length) return;
    if (g.started) this.opts.emit({ type: 'strokeTiles', tiles: fresh });
    else g.buffer.push(...fresh);
  }

  private emitRectPreview(g: StrokeGesture): void {
    this.opts.emit({ type: 'rectPreview', tiles: tileRect(g.startTile, g.lastTile) });
  }

  private edgeScroll(g: StrokeGesture, now: number): void {
    if (!g.started) return;
    const { w, h } = this.opts.getViewSize();
    const vx = g.last.x < EDGE_PX ? -1 : g.last.x > w - EDGE_PX ? 1 : 0;
    const vy = g.last.y < EDGE_PX ? -1 : g.last.y > h - EDGE_PX ? 1 : 0;
    if (vx === 0 && vy === 0) {
      g.edgeTime = null;
      return;
    }
    const dt = g.edgeTime === null ? 0 : now - g.edgeTime;
    g.edgeTime = now;
    if (dt <= 0) return;
    const step = (EDGE_SPEED * dt) / 1000;
    this.emitPan(vx * step, vy * step);
    // The camera moved under a still pointer: keep painting at its new world tile.
    this.extend(g, g.last, now);
  }

  private emitPan(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    // `+ 0` normalises -0 to 0.
    this.opts.emit({ type: 'pan', dx: dx + 0, dy: dy + 0 });
  }

  private release(e: PointerLike, cancelled: boolean): void {
    const now = this.now();
    if (e.pointerType === 'pen' && this.pens.delete(e.pointerId)) this.penUpTime = now;
    if (e.pointerType === 'touch') {
      if (this.ignored.delete(e.pointerId)) return;
      if (!this.touches.delete(e.pointerId)) return;
      if (this.g.kind === 'pinch') {
        // A stray extra finger lifting does not end the pinch.
        if (this.g.ids.includes(e.pointerId)) this.g = this.touches.size > 0 ? { kind: 'pinchEnding' } : NONE;
        return;
      }
      if (this.g.kind === 'pinchEnding') {
        if (this.touches.size === 0) this.g = NONE;
        return;
      }
    }
    const g = this.g;
    if (!('id' in g) || g.id !== e.pointerId) return;
    this.g = NONE;
    if (g.kind === 'stroke') {
      if (cancelled) {
        if (g.started) this.opts.emit({ type: 'strokeCancel' });
        return;
      }
      this.extend(g, pos(e), now);
      if (!g.started) this.begin(g);
      if (g.rect) this.opts.emit({ type: 'strokeTiles', tiles: tileRect(g.startTile, g.lastTile) });
      this.opts.emit({ type: 'strokeEnd' });
    } else if (g.kind === 'tap' && !cancelled && dist(pos(e), g.down) < TOUCH_SLOP_PX) {
      this.opts.emit({ type: 'tap', tx: g.tile.tx, ty: g.tile.ty });
    } else if (g.kind === 'marquee') {
      if (cancelled) { this.opts.emit({ type: 'marqueeCancel' }); return; }
      const b = screenToTile(this.opts.getCamera(), e.clientX, e.clientY);
      this.opts.emit({ type: 'marqueeEnd', a: g.a, b });
    }
  }
}
