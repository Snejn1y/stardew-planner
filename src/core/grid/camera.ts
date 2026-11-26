/** x,y: world px at the screen top-left; scale: screen px per world px. */
export interface Camera { x: number; y: number; scale: number }

export const TILE = 16;

export function screenToTile(cam: Camera, sx: number, sy: number): { tx: number; ty: number } {
  return {
    tx: Math.floor((cam.x + sx / cam.scale) / TILE),
    ty: Math.floor((cam.y + sy / cam.scale) / TILE),
  };
}

export function tileToScreen(cam: Camera, tx: number, ty: number): { sx: number; sy: number } {
  return { sx: (tx * TILE - cam.x) * cam.scale, sy: (ty * TILE - cam.y) * cam.scale };
}

/** Multiply scale by factor (clamped to [min,max]), keeping the world point under (sx,sy) fixed. */
export function zoomAt(cam: Camera, factor: number, sx: number, sy: number, min: number, max: number): Camera {
  const scale = Math.min(max, Math.max(min, cam.scale * factor));
  return {
    x: cam.x + sx / cam.scale - sx / scale,
    y: cam.y + sy / cam.scale - sy / scale,
    scale,
  };
}

/** Largest scale that fits the whole world in the view, with the world centred. */
export function fitCamera(worldW: number, worldH: number, viewW: number, viewH: number): Camera {
  const scale = Math.min(viewW / worldW, viewH / worldH);
  return { x: (worldW - viewW / scale) / 2, y: (worldH - viewH / scale) / 2, scale };
}

/** Keep the visible range within half a view (screen px) of empty space beyond each world edge. */
export function clampCamera(cam: Camera, worldW: number, worldH: number, viewW: number, viewH: number): Camera {
  const axis = (pos: number, world: number, view: number): number => {
    const half = view / cam.scale / 2;
    return Math.min(world - half, Math.max(-half, pos));
  };
  return { ...cam, x: axis(cam.x, worldW, viewW), y: axis(cam.y, worldH, viewH) };
}
