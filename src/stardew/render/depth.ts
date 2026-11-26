/**
 * Draw-order keys for the scene's sortable layers (pure, unit-tested).
 * Main layer: footprint bottom y, then x, then plan order (permanent map bushes take order 0, placements idx + 1).
 * Key = (bottomY * STRIDE + x) * ORDER + order. With STRIDE = 2^12 tiles and ORDER = 2^20 the largest key is
 * < 2^44, well inside exact float range (2^53); up to ORDER - 1 placements keep their plan order.
 */
export const STRIDE = 4096;
export const ORDER = 2 ** 20;

export function mainZ(bottomY: number, x: number, order: number): number {
  return (bottomY * STRIDE + x) * ORDER + order;
}

/** Ground layer: plan order only. */
export function groundZ(idx: number): number {
  return idx;
}
