/**
 * The farm canvas: Pixi scene + minimap + zoom controls, driven by the InputController.
 * - Pointer events go to the controller in canvas-relative px, with pointer capture; lost capture (without an up),
 *   window blur and a hidden page reset it. tick() runs every animation frame while the page is visible.
 * - Actions map to store calls: strokes place (paint/rect: frame or fill, see store.rectTargets) or erase (a tap until
 *   the controller's strokeDrag, then a drag that clears and marks every tile it sweeps); taps select; pan/zoom move the camera
 *   synchronously (edge scroll relies on that).
 * - Select mode: a pointer that goes down on the selected placement drags it. The controller then runs that
 *   gesture as a paint stroke (for touch deferral, palm rejection and edge scroll); the target follows the pointer
 *   with a live canPlace(ignoreUid) ghost, and the drop commits it or snaps back.
 * - Refusals: tiles a tap or stroke could not place on (and a refused drop) flash red briefly; when a stroke placed
 *   nothing, a short reason shows above the toolbar (iPads without Pencil hover never see the ghost).
 */
import { installGestureGuards } from '../pwa/hardening';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { clampCamera, fitCamera, screenToTile, TILE, zoomAt, type Camera } from '../core/grid/camera';
import { InputController, type InputAction, type PointerLike, type ToolMode } from '../core/input/controller';
import type { Catalog } from '../stardew/data/types';
import { debugEnabled, installDebugHook } from '../stardew/render/debug';
import { Minimap } from '../stardew/render/minimap';
import { Scene } from '../stardew/render/scene';
import type { AppState, PlannerStore } from './store';
import { PRIORITY, type RejectReason } from '../stardew/rules/check';
import { REJECT_TEXT, T } from './text';
import { mayStartMoveDrag } from './moveDrag';
import { ZoomControls } from './ZoomControls';

export interface MapApi { centreOn(uid: string): void; thumbnail(maxW: number): Promise<Blob | undefined> }

const MAX_SCALE = 8;
const MINIMAP_CSS = 150;
const HINT_MS = 2000;

/** The higher-priority of two reasons (PRIORITY order). */
const worse = (a: RejectReason | undefined, b: RejectReason | undefined) =>
  a === undefined ? b : b === undefined ? a : PRIORITY.indexOf(a) <= PRIORITY.indexOf(b) ? a : b;

interface MoveDrag { uid: string; itemId: string; pointerId: number; grabX: number; grabY: number; sx: number; sy: number; target: { x: number; y: number } | null }

export function MapView({ store, catalog, apiRef }: { store: PlannerStore; catalog: Catalog; apiRef?: Ref<MapApi> }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const [hint, setHint] = useState<string | null>(null);
  const zoomRef = useRef<{ zoom(f: number): void; fit(): void; centreOn(uid: string): void; thumbnail(maxW: number): Promise<Blob | undefined> } | null>(null);

  useImperativeHandle(apiRef, () => ({
    centreOn: (uid) => zoomRef.current?.centreOn(uid),
    thumbnail: async (maxW) => zoomRef.current?.thumbnail(maxW),
  }), []);

  useEffect(() => {
    const host = hostRef.current!, canvas = canvasRef.current!, miniEl = miniRef.current!;
    const scene = new Scene(canvas, catalog);
    const minimap = new Minimap(miniEl);
    const dpr = window.devicePixelRatio || 1;
    miniEl.width = Math.round(MINIMAP_CSS * dpr);
    miniEl.height = Math.round(MINIMAP_CSS * dpr);

    let st: AppState = store.getState();
    const view = () => ({ w: Math.max(1, host.clientWidth), h: Math.max(1, host.clientHeight) });
    const world = () => ({ w: st.map.width * TILE, h: st.map.height * TILE });
    const fit = () => { const v = view(), w = world(); return fitCamera(w.w, w.h, v.w, v.h); };
    let cam: Camera = fit();
    let miniRaf = 0;
    const drawMinimap = () => {
      if (miniRaf) return;
      miniRaf = requestAnimationFrame(() => { miniRaf = 0; minimap.update(st.map, st.plan.season, st.plan, cam, view()); });
    };
    const setCam = (c: Camera) => {
      const v = view(), w = world();
      cam = clampCamera(c, w.w, w.h, v.w, v.h);
      scene.setCamera(cam);
      drawMinimap();
    };
    const minScale = () => Math.min(fit().scale * 0.75, 1);
    const zoomBy = (factor: number, sx: number, sy: number) => setCam(zoomAt(cam, factor, sx, sy, minScale(), MAX_SCALE));

    const installDebug = () => {
      if (debugEnabled()) installDebugHook(scene, st.map, catalog, { plan: () => store.getState().plan, camera: () => cam, setCamera: setCam });
    };

    // --- store → scene ----------------------------------------------------
    const loadFarm = () => { void scene.setFarm(st.map, st.plan.season); };
    scene.setPlan(st.plan, st.warnings);
    setCam(cam);
    loadFarm();
    installDebug();
    const unsubscribe = store.subscribe(() => {
      const prev = st;
      st = store.getState();
      if (st.map !== prev.map) { loadFarm(); setCam(fit()); installDebug(); } else if (st.plan.season !== prev.plan.season) loadFarm();
      if (st.plan !== prev.plan || st.warnings !== prev.warnings) { scene.setPlan(st.plan, st.warnings); drawMinimap(); }
      if (st.selection !== prev.selection) scene.setSelection(st.selection);
      if (st.showAllAoe !== prev.showAllAoe) scene.setShowAllAoe(st.showAllAoe);
      if (st.mode !== prev.mode || st.selectedItem !== prev.selectedItem || st.rectVariant !== prev.rectVariant) clearOverlays();
    });

    minimap.onJump((wx, wy) => {
      const v = view();
      setCam({ ...cam, x: wx - v.w / cam.scale / 2, y: wy - v.h / cam.scale / 2 });
    });

    // --- refusal feedback (no Pencil hover on many iPads: say why nothing was placed) ---
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    const showHint = (reason: RejectReason | undefined) => {
      if (!reason) return;
      clearTimeout(hintTimer);
      setHint(REJECT_TEXT[reason]);
      hintTimer = setTimeout(() => setHint(null), HINT_MS);
    };
    /** This stroke so far: placements made and the worst refusal reason. */
    let strokeFeedback = { placed: 0, reason: undefined as RejectReason | undefined };
    /** The controller said this stroke is a drag (not a wobbly tap). */
    let strokeDragged = false;

    // --- overlays -----------------------------------------------------------
    let drag: MoveDrag | null = null;
    let hover: { tx: number; ty: number } | null = null;
    const clearOverlays = () => { scene.setGhost(null); scene.setPreviewTiles([], []); };
    const showHover = () => {
      if (!hover || store.getState().stroking || drag) return;
      const { mode, selectedItem } = store.getState();
      if ((mode === 'paint' || mode === 'rect') && selectedItem && store.item(selectedItem)) {
        scene.setGhost({ itemId: selectedItem, tx: hover.tx, ty: hover.ty, check: store.check(selectedItem, hover.tx, hover.ty) });
      } else if (mode === 'erase') {
        const p = store.erasableAt(hover.tx, hover.ty);
        const item = p && store.item(p.itemId);
        const tiles = [];
        if (p && item) for (let dy = 0; dy < item.footprint.h; dy++) for (let dx = 0; dx < item.footprint.w; dx++) tiles.push({ tx: p.x + dx, ty: p.y + dy });
        scene.setPreviewTiles(tiles, tiles.map(() => false));
      } else {
        clearOverlays();
      }
    };
    /** An eraser drag: mark the tiles it has swept (their contents are gone). */
    const showErased = () => {
      const tiles = store.erasedTiles();
      if (tiles.length) scene.setPreviewTiles(tiles, tiles.map(() => false));
    };
    const updateDrag = () => {
      if (!drag) return;
      const t = screenToTile(cam, drag.sx, drag.sy);
      const x = t.tx - drag.grabX, y = t.ty - drag.grabY;
      if (drag.target && drag.target.x === x && drag.target.y === y) return;
      drag.target = { x, y };
      scene.setGhost({ itemId: drag.itemId, tx: x, ty: y, check: store.check(drag.itemId, x, y, drag.uid) });
    };
    const endDrag = (commit: boolean) => {
      const d = drag;
      drag = null;
      scene.setGhost(null);
      if (commit && d?.target && !store.moveSelected(d.target.x, d.target.y)) { // refused → stays (snaps back)
        const c = store.check(d.itemId, d.target.x, d.target.y, d.uid);
        scene.flashTiles(c.badTiles);
        showHint(c.reason);
      }
    };

    // --- actions --------------------------------------------------------------
    const onAction = (a: InputAction) => {
      const s = store.getState();
      switch (a.type) {
        case 'pan': setCam({ ...cam, x: cam.x + a.dx / cam.scale, y: cam.y + a.dy / cam.scale }); return;
        case 'zoom': zoomBy(a.factor, a.sx, a.sy); return;
        case 'hover': hover = { tx: a.tx, ty: a.ty }; showHover(); return;
        case 'tap': if (s.mode === 'select') store.select(a.tx, a.ty); return;
        case 'strokeStart':
          if (drag) { updateDrag(); return; }
          clearOverlays();
          strokeFeedback = { placed: 0, reason: undefined };
          strokeDragged = false;
          store.beginStroke();
          return;
        case 'strokeDrag':
          if (drag) return;
          strokeDragged = true;
          if (s.mode === 'erase') { store.erase([], true); showErased(); }
          return;
        case 'strokeTiles':
          if (drag) { updateDrag(); return; }
          if (s.mode === 'erase') { store.erase(a.tiles, strokeDragged); showErased(); }
          else {
            scene.setPreviewTiles([], []);
            const r = store.applyStroke(s.mode === 'rect' ? store.rectTargets(a.tiles) : a.tiles);
            scene.flashTiles(r.refused);
            strokeFeedback.placed += r.placed;
            strokeFeedback.reason = worse(strokeFeedback.reason, r.reason);
          }
          return;
        case 'rectPreview': {
          if (drag) return;
          // Exactly what the commit will place (whole footprints), and the tiles it will refuse.
          const pv = store.rectPreview(a.tiles);
          scene.setPreviewTiles(pv.tiles, pv.ok);
          return;
        }
        case 'strokeEnd':
          if (drag) { endDrag(true); return; }
          store.endStroke();
          scene.setPreviewTiles([], []);
          if (strokeFeedback.placed === 0 && s.mode !== 'erase') showHint(strokeFeedback.reason);
          return;
        case 'strokeCancel':
          if (drag) { endDrag(false); return; }
          store.cancelStroke();
          scene.setPreviewTiles([], []);
          return;
      }
    };

    const ctrl = new InputController({
      getCamera: () => cam,
      getMode: (): ToolMode => (drag ? 'paint' : store.getState().mode),
      getViewSize: view,
      emit: onAction,
    });

    // --- DOM wiring -------------------------------------------------------------
    const active = new Map<number, PointerLike['pointerType']>();
    const like = (e: PointerEvent): PointerLike => {
      const r = canvas.getBoundingClientRect();
      const pointerType = e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse';
      return { pointerId: e.pointerId, pointerType, clientX: e.clientX - r.left, clientY: e.clientY - r.top, button: e.button, buttons: e.buttons };
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
      const p = like(e);
      active.set(e.pointerId, p.pointerType);
      const s = store.getState();
      if (!drag && s.mode === 'select' && s.selection && mayStartMoveDrag(active, p)) {
        const sel = store.selectedPlacement();
        const item = sel && store.item(sel.itemId);
        const t = screenToTile(cam, p.clientX, p.clientY);
        if (sel && item && t.tx >= sel.x && t.tx < sel.x + item.footprint.w && t.ty >= sel.y && t.ty < sel.y + item.footprint.h) {
          drag = { uid: sel.uid, itemId: sel.itemId, pointerId: e.pointerId, grabX: t.tx - sel.x, grabY: t.ty - sel.y, sx: p.clientX, sy: p.clientY, target: null };
        }
      }
      ctrl.pointerDown(p);
    };
    const onMove = (e: PointerEvent) => {
      const p = like(e);
      ctrl.pointerMove(p);
      if (drag && drag.pointerId === e.pointerId) { drag.sx = p.clientX; drag.sy = p.clientY; if (drag.target) updateDrag(); }
    };
    const onUp = (e: PointerEvent) => {
      active.delete(e.pointerId);
      ctrl.pointerUp(like(e));
      if (drag && drag.pointerId === e.pointerId) endDrag(false); // the controller never started it as a stroke
    };
    const onCancel = (e: PointerEvent) => {
      active.delete(e.pointerId);
      ctrl.pointerCancel(like(e));
      if (drag && drag.pointerId === e.pointerId) endDrag(false);
    };
    const resetAll = () => {
      active.clear();
      ctrl.reset();
      if (drag) endDrag(false);
      store.cancelStroke();
    };
    const onLostCapture = (e: PointerEvent) => { if (active.has(e.pointerId)) resetAll(); };
    const onLeave = (e: PointerEvent) => { if (e.buttons === 0) { hover = null; if (!drag) clearOverlays(); } };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      ctrl.wheel({ deltaY: e.deltaY, clientX: e.clientX - r.left, clientY: e.clientY - r.top, ctrlKey: e.ctrlKey });
    };
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const down = e.type === 'keydown';
      if (e.code === 'Space') { e.preventDefault(); ctrl.key({ code: 'Space', down }); return; }
      if (!down) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
      else if (mod && e.code === 'KeyY') { e.preventDefault(); store.redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && store.getState().mode === 'select') { e.preventDefault(); store.deleteSelected(); }
      else if (e.key === 'Escape') store.setSelection(null);
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') resetAll(); };
    const noMenu = (e: Event) => e.preventDefault();

    const ac = new AbortController();
    const o = { signal: ac.signal };
    canvas.addEventListener('pointerdown', onDown, o);
    canvas.addEventListener('pointermove', onMove, o);
    canvas.addEventListener('pointerup', onUp, o);
    canvas.addEventListener('pointercancel', onCancel, o);
    canvas.addEventListener('lostpointercapture', onLostCapture, o);
    canvas.addEventListener('pointerleave', onLeave, o);
    canvas.addEventListener('wheel', onWheel, { signal: ac.signal, passive: false });
    canvas.addEventListener('contextmenu', noMenu, o);
    installGestureGuards(host, ac.signal);
    window.addEventListener('keydown', onKey, o);
    window.addEventListener('keyup', onKey, o);
    window.addEventListener('blur', resetAll, o);
    document.addEventListener('visibilitychange', onVisibility, o);

    let raf = 0;
    const loop = () => { ctrl.tick(performance.now()); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);

    const resize = new ResizeObserver(() => setCam(cam));
    resize.observe(host);

    zoomRef.current = {
      zoom: (f) => { const v = view(); zoomBy(f, v.w / 2, v.h / 2); },
      fit: () => setCam(fit()),
      thumbnail: (maxW) => scene.thumbnail(maxW),
      centreOn: (uid) => {
        const p = store.getState().plan.placements.find((q) => q.uid === uid);
        const item = p && store.item(p.itemId);
        if (!p || !item) return;
        const v = view();
        const scale = Math.max(cam.scale, 2);
        setCam({ scale, x: (p.x + item.footprint.w / 2) * TILE - v.w / scale / 2, y: (p.y + item.footprint.h / 2) * TILE - v.h / scale / 2 });
      },
    };

    return () => {
      clearTimeout(hintTimer);
      zoomRef.current = null;
      ac.abort();
      cancelAnimationFrame(raf);
      cancelAnimationFrame(miniRaf);
      resize.disconnect();
      unsubscribe();
      scene.destroy();
      minimap.destroy();
    };
  }, [store, catalog]);

  return (
    <div className="mapview" ref={hostRef}>
      <canvas ref={canvasRef} className="scene" />
      {hint && <div className="refusal-hint" role="status"><span>{hint}</span></div>}
      <ZoomControls onZoom={(f) => zoomRef.current?.zoom(f)} onFit={() => zoomRef.current?.fit()} />
      <canvas ref={miniRef} className="minimap" data-minimap="" data-overlay="" aria-label={T.minimap} role="img"
        style={{ width: MINIMAP_CSS, height: MINIMAP_CSS }} />
    </div>
  );
}
