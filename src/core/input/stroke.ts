export interface TilePos { tx: number; ty: number }

/** Bresenham line from a to b, both ends included, each tile once, 8-connected. */
export function tileLine(a: TilePos, b: TilePos): TilePos[] {
  const dx = Math.abs(b.tx - a.tx);
  const dy = -Math.abs(b.ty - a.ty);
  const sx = a.tx < b.tx ? 1 : -1;
  const sy = a.ty < b.ty ? 1 : -1;
  let err = dx + dy;
  let { tx, ty } = a;
  const out: TilePos[] = [];
  for (;;) {
    out.push({ tx, ty });
    if (tx === b.tx && ty === b.ty) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; tx += sx; }
    if (e2 <= dx) { err += dx; ty += sy; }
  }
}

/** Every tile of the rectangle spanned by corners a and b (inclusive), row by row. */
export function tileRect(a: TilePos, b: TilePos): TilePos[] {
  const x0 = Math.min(a.tx, b.tx), x1 = Math.max(a.tx, b.tx);
  const y0 = Math.min(a.ty, b.ty), y1 = Math.max(a.ty, b.ty);
  const out: TilePos[] = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) out.push({ tx, ty });
  return out;
}
