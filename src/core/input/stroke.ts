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

/**
 * Top-left anchors of a w x h footprint along the perimeter of the rectangle spanned by a and b: the rectangle is cut
 * into whole w x h cells from its top-left corner (leftover tiles at the right/bottom are dropped, at least one cell
 * each way) and the border cells are kept, row by row. Anchors never overlap; a one-cell-wide or -tall rectangle is
 * a line.
 */
export function rectOutline(a: TilePos, b: TilePos, w: number, h: number): TilePos[] {
  const x0 = Math.min(a.tx, b.tx), y0 = Math.min(a.ty, b.ty);
  const cols = Math.max(1, Math.floor((Math.abs(b.tx - a.tx) + 1) / w));
  const rows = Math.max(1, Math.floor((Math.abs(b.ty - a.ty) + 1) / h));
  const out: TilePos[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (j === 0 || j === rows - 1 || i === 0 || i === cols - 1) out.push({ tx: x0 + i * w, ty: y0 + j * h });
    }
  }
  return out;
}

/**
 * Greedy placement of a w x h footprint, shared by placing and its preview: each tile in order is tried as an anchor
 * unless a tile of the footprint anchored there is already in `covered` (taken earlier in this stroke); `tryAt`
 * decides and an accepted anchor adds its footprint to `covered`. Returns the accepted anchors.
 */
export function placeGreedy(tiles: TilePos[], w: number, h: number, covered: Set<string>, tryAt: (t: TilePos) => boolean): TilePos[] {
  const out: TilePos[] = [];
  const free = (t: TilePos) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) if (covered.has(`${t.tx + dx},${t.ty + dy}`)) return false;
    return true;
  };
  for (const t of tiles) {
    if (!free(t) || !tryAt(t)) continue;
    out.push(t);
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) covered.add(`${t.tx + dx},${t.ty + dy}`);
  }
  return out;
}
