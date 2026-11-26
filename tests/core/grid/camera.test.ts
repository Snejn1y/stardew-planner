import { describe, it, expect } from 'vitest';
import { TILE, screenToTile, tileToScreen, zoomAt, fitCamera, clampCamera, type Camera } from '../../../src/core/grid/camera';

describe('camera', () => {
  it('screenToTile inverts tileToScreen for scales 0.5-8', () => {
    for (const scale of [0.5, 0.788, 1, 2, 3.5, 8]) {
      const cam: Camera = { x: 37.5, y: -12, scale };
      for (const [tx, ty] of [[0, 0], [5, 7], [79, 64], [-3, 2]]) {
        const { sx, sy } = tileToScreen(cam, tx, ty);
        expect(screenToTile(cam, sx + 0.1, sy + 0.1)).toEqual({ tx, ty });
      }
    }
  });

  it('screenToTile floors', () => {
    const cam: Camera = { x: 0, y: 0, scale: 1 };
    expect(screenToTile(cam, 15.9, 16)).toEqual({ tx: 0, ty: 1 });
    expect(screenToTile(cam, -0.1, 0)).toEqual({ tx: -1, ty: 0 });
  });

  it('zoomAt keeps the world point under the cursor fixed', () => {
    const cam: Camera = { x: 100, y: 50, scale: 1.5 };
    const [sx, sy] = [300, 200];
    const wx = cam.x + sx / cam.scale;
    const wy = cam.y + sy / cam.scale;
    const z = zoomAt(cam, 2, sx, sy, 0.5, 8);
    expect(z.scale).toBe(3);
    expect(z.x + sx / z.scale).toBeCloseTo(wx, 9);
    expect(z.y + sy / z.scale).toBeCloseTo(wy, 9);
  });

  it('zoomAt clamps scale to [min,max] and still keeps the point fixed', () => {
    const cam: Camera = { x: 10, y: 20, scale: 4 };
    const z = zoomAt(cam, 10, 50, 60, 0.5, 8);
    expect(z.scale).toBe(8);
    expect(z.x + 50 / 8).toBeCloseTo(10 + 50 / 4, 9);
    expect(zoomAt(cam, 0.001, 0, 0, 0.5, 8).scale).toBe(0.5);
  });

  it('fitCamera fits an 80x65 farm in 1180x820 and centres it', () => {
    const [ww, wh] = [80 * TILE, 65 * TILE];
    const cam = fitCamera(ww, wh, 1180, 820);
    expect(cam.scale).toBeCloseTo(0.788, 3);
    expect(TILE * cam.scale).toBeCloseTo(12.6, 1);
    expect(-cam.x * cam.scale).toBeCloseTo((1180 - ww * cam.scale) / 2, 6);
    expect(-cam.y * cam.scale).toBeCloseTo((820 - wh * cam.scale) / 2, 6);
  });

  it('clampCamera shows at most half a view of empty space', () => {
    const [ww, wh, vw, vh] = [1280, 1040, 1180, 820];
    const scale = 2;
    const c = clampCamera({ x: -99999, y: -99999, scale }, ww, wh, vw, vh);
    expect(-c.x * scale).toBeCloseTo(vw / 2, 6);
    expect(-c.y * scale).toBeCloseTo(vh / 2, 6);
    const d = clampCamera({ x: 99999, y: 99999, scale }, ww, wh, vw, vh);
    expect((d.x + vw / scale - ww) * scale).toBeCloseTo(vw / 2, 6);
    expect((d.y + vh / scale - wh) * scale).toBeCloseTo(vh / 2, 6);
  });

  it('clampCamera leaves in-range cameras and allows a centred small world', () => {
    const inRange: Camera = { x: 100, y: 100, scale: 2 };
    expect(clampCamera(inRange, 1280, 1040, 1180, 820)).toEqual(inRange);
    const fit = fitCamera(100, 100, 1180, 820);
    expect(clampCamera(fit, 100, 100, 1180, 820)).toEqual(fit);
  });
});
