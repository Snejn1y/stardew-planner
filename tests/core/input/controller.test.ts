import { describe, it, expect } from 'vitest';
import { InputController, type InputAction, type PointerLike, type ToolMode } from '../../../src/core/input/controller';
import { tileLine, tileRect } from '../../../src/core/input/stroke';
import { zoomAt, type Camera } from '../../../src/core/grid/camera';

type Tile = { tx: number; ty: number };
const key = (t: Tile) => `${t.tx},${t.ty}`;

/** scale 2 -> one tile is 32 screen px; c(t) is the screen px at a tile's centre. */
const c = (t: number) => t * 32 + 16;

function setup(mode: ToolMode = 'paint', opts: { applyCamera?: boolean } = {}) {
  const env = {
    cam: { x: 0, y: 0, scale: 2 } as Camera,
    mode,
    t: 0,
    actions: [] as InputAction[],
  };
  const ctl = new InputController({
    getCamera: () => env.cam,
    getMode: () => env.mode,
    getViewSize: () => ({ w: 1000, h: 800 }),
    now: () => env.t,
    emit: (a) => {
      env.actions.push(a);
      if (opts.applyCamera) {
        if (a.type === 'pan') env.cam = { ...env.cam, x: env.cam.x + a.dx / env.cam.scale, y: env.cam.y + a.dy / env.cam.scale };
        if (a.type === 'zoom') env.cam = zoomAt(env.cam, a.factor, a.sx, a.sy, 0.25, 16);
      }
    },
  });
  return { env, ctl };
}

function p(pointerType: PointerLike['pointerType'], x: number, y: number, extra: Partial<PointerLike> = {}): PointerLike {
  const pointerId = pointerType === 'mouse' ? 1 : pointerType === 'pen' ? 2 : 10;
  return { pointerId, pointerType, clientX: x, clientY: y, button: 0, buttons: 1, ...extra };
}

const types = (as: InputAction[]) => as.map((a) => a.type);
const strokeTiles = (as: InputAction[]): Tile[] => as.flatMap((a) => (a.type === 'strokeTiles' ? a.tiles : []));
const of = <T extends InputAction['type']>(as: InputAction[], t: T) =>
  as.filter((a): a is Extract<InputAction, { type: T }> => a.type === t);

describe('tap vs drag (strokeDrag)', () => {
  // scale 2: a tile is 32 px, the threshold is max(10, 16) = 16 px.
  it('a pen tap that wobbles 3 px across a tile edge sends the second tile but no strokeDrag', () => {
    const { env, ctl } = setup('erase');
    ctl.pointerDown(p('pen', 31, 10)); // tile (0,0), 1 px from its right edge
    ctl.pointerMove(p('pen', 34, 10)); // tile (1,0)
    ctl.pointerUp(p('pen', 34, 10, { buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeTiles', 'strokeEnd']);
  });

  it('strokeDrag comes once, before the tiles of the move that crosses the threshold', () => {
    const { env, ctl } = setup('erase');
    ctl.pointerDown(p('pen', 16, 16));
    ctl.pointerMove(p('pen', 28, 16)); // 12 px: same tile, not yet
    ctl.pointerMove(p('pen', 40, 16)); // 24 px: drag, tile (1,0)
    ctl.pointerMove(p('pen', 80, 16));
    ctl.pointerUp(p('pen', 80, 16, { buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeDrag', 'strokeTiles', 'strokeTiles', 'strokeEnd']);
  });

  it('the threshold is at least 10 px when zoomed out', () => {
    const { env, ctl } = setup('erase');
    env.cam = { x: 0, y: 0, scale: 0.5 }; // half a tile = 4 px
    ctl.pointerDown(p('pen', 2, 2));
    ctl.pointerMove(p('pen', 10, 2)); // 8 px: tile (1,0), no drag
    expect(types(env.actions)).not.toContain('strokeDrag');
    ctl.pointerMove(p('pen', 12, 2)); // 10 px
    expect(types(env.actions)).toContain('strokeDrag');
  });

  it('a deferred touch that already moved far sends strokeDrag right after strokeStart', () => {
    const { env, ctl } = setup('erase');
    ctl.pointerDown(p('touch', 16, 16));
    ctl.pointerMove(p('touch', 60, 16));
    expect(types(env.actions).slice(0, 2)).toEqual(['strokeStart', 'strokeDrag']);
  });
});

describe('pen / mouse strokes', () => {
  it('fast pen drag from (0,0) to (10,3) emits every tile of tileLine', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(10), c(3)));
    ctl.pointerUp(p('pen', c(10), c(3), { buttons: 0 }));
    expect(types(env.actions)[0]).toBe('strokeStart');
    expect(types(env.actions).at(-1)).toBe('strokeEnd');
    expect(strokeTiles(env.actions)).toEqual(tileLine({ tx: 0, ty: 0 }, { tx: 10, ty: 3 }));
  });

  it('never emits a tile twice within one stroke, even when revisited', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(5), c(0)));
    ctl.pointerMove(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(5), c(0)));
    ctl.pointerMove(p('pen', c(5), c(2)));
    ctl.pointerUp(p('pen', c(5), c(2), { buttons: 0 }));
    const tiles = strokeTiles(env.actions).map(key);
    expect(new Set(tiles).size).toBe(tiles.length);
    expect(tiles).toEqual(['0,0', '1,0', '2,0', '3,0', '4,0', '5,0', '5,1', '5,2']);
    expect(of(env.actions, 'strokeTiles').every((a) => a.tiles.length > 0)).toBe(true);
  });

  it('a new stroke may paint the same tiles again', () => {
    const { env, ctl } = setup();
    for (let i = 0; i < 2; i++) {
      ctl.pointerDown(p('pen', c(1), c(1)));
      ctl.pointerUp(p('pen', c(1), c(1), { buttons: 0 }));
    }
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd', 'strokeStart', 'strokeTiles', 'strokeEnd']);
  });

  it('erase mode strokes like paint', () => {
    const { env, ctl } = setup('erase');
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(2), c(0)));
    ctl.pointerUp(p('pen', c(2), c(0), { buttons: 0 }));
    expect(strokeTiles(env.actions).map(key)).toEqual(['0,0', '1,0', '2,0']);
  });

  it('left mouse paints like the pen; right button does nothing', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('mouse', c(0), c(0), { button: 2, buttons: 2 }));
    ctl.pointerMove(p('mouse', c(2), c(0), { buttons: 2 }));
    ctl.pointerUp(p('mouse', c(2), c(0), { button: 2, buttons: 0 }));
    expect(env.actions).toEqual([]);
    ctl.pointerDown(p('mouse', c(0), c(0)));
    ctl.pointerMove(p('mouse', c(2), c(0)));
    ctl.pointerUp(p('mouse', c(2), c(0), { buttons: 0 }));
    expect(strokeTiles(env.actions).map(key)).toEqual(['0,0', '1,0', '2,0']);
  });

  it('rect mode emits one strokeTiles with w*h tiles', () => {
    const { env, ctl } = setup('rect');
    ctl.pointerDown(p('pen', c(1), c(1)));
    ctl.pointerMove(p('pen', c(3), c(2)));
    ctl.pointerMove(p('pen', c(4), c(3)));
    ctl.pointerUp(p('pen', c(4), c(3), { buttons: 0 }));
    const st = of(env.actions, 'strokeTiles');
    expect(st.length).toBe(1);
    expect(st[0].tiles.length).toBe(4 * 3);
    expect(st[0].tiles).toEqual(tileRect({ tx: 1, ty: 1 }, { tx: 4, ty: 3 }));
    const previews = of(env.actions, 'rectPreview');
    expect(previews.length).toBeGreaterThan(0);
    expect(previews.at(-1)!.tiles.length).toBe(12);
    expect(types(env.actions)[0]).toBe('strokeStart');
    expect(types(env.actions).slice(-2)).toEqual(['strokeTiles', 'strokeEnd']);
  });

  it('pan mode pen drag emits pan, never strokeTiles', () => {
    const { env, ctl } = setup('pan');
    ctl.pointerDown(p('pen', 100, 100));
    ctl.pointerMove(p('pen', 130, 90));
    ctl.pointerMove(p('pen', 150, 120));
    ctl.pointerUp(p('pen', 150, 120, { buttons: 0 }));
    expect(types(env.actions).every((t) => t === 'pan')).toBe(true);
    // pan dx/dy = camera movement in screen px: dragging the content right moves the camera left.
    expect(of(env.actions, 'pan')).toEqual([
      { type: 'pan', dx: -30, dy: 10 },
      { type: 'pan', dx: -20, dy: -30 },
    ]);
  });

  it('pointerCancel ends an active stroke with strokeCancel', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(2), c(0)));
    ctl.pointerCancel(p('pen', c(2), c(0)));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeDrag', 'strokeTiles', 'strokeCancel']);
    ctl.pointerMove(p('pen', c(4), c(0)));
    expect(types(env.actions).at(-1)).toBe('strokeCancel');
  });

  it('select mode emits tap on up; a drag is not a tap but a selection rectangle', () => {
    const { env, ctl } = setup('select');
    ctl.pointerDown(p('pen', c(3), c(4)));
    ctl.pointerMove(p('pen', c(3) + 2, c(4) + 1));
    ctl.pointerUp(p('pen', c(3) + 2, c(4) + 1, { buttons: 0 }));
    expect(env.actions).toEqual([{ type: 'tap', tx: 3, ty: 4 }]);
    env.actions = [];
    ctl.pointerDown(p('pen', c(3), c(4)));
    ctl.pointerMove(p('pen', c(6), c(4)));
    ctl.pointerMove(p('pen', c(6) + 3, c(4) + 2)); // same tile: nothing new
    ctl.pointerMove(p('pen', c(6), c(7)));
    ctl.pointerUp(p('pen', c(6), c(7), { buttons: 0 }));
    expect(env.actions).toEqual([
      { type: 'marquee', a: { tx: 3, ty: 4 }, b: { tx: 6, ty: 4 } },
      { type: 'marquee', a: { tx: 3, ty: 4 }, b: { tx: 6, ty: 7 } },
      { type: 'marqueeEnd', a: { tx: 3, ty: 4 }, b: { tx: 6, ty: 7 } },
    ]);
  });

  it('a selection rectangle is cancelled by a second finger (pinch) and by pointercancel', () => {
    const { env, ctl } = setup('select');
    ctl.pointerDown(p('touch', c(1), c(1)));
    ctl.pointerMove(p('touch', c(4), c(4)));
    ctl.pointerDown(p('touch', c(8), c(8), { pointerId: 11 }));
    expect(types(env.actions)).toEqual(['marquee', 'marqueeCancel']);
    ctl.pointerUp(p('touch', c(4), c(4), { buttons: 0 }));
    ctl.pointerUp(p('touch', c(8), c(8), { pointerId: 11, buttons: 0 }));
    env.actions = [];
    ctl.pointerDown(p('pen', c(1), c(1)));
    ctl.pointerMove(p('pen', c(3), c(1)));
    ctl.pointerCancel(p('pen', c(3), c(1), { buttons: 0 }));
    expect(types(env.actions)).toEqual(['marquee', 'marqueeCancel']);
  });
});

describe('hover', () => {
  it('pen hover and button-less mouse moves emit hover; touch never does', () => {
    const { env, ctl } = setup();
    ctl.pointerMove(p('pen', c(2), c(3), { buttons: 0 }));
    ctl.pointerMove(p('mouse', c(4), c(5), { buttons: 0 }));
    ctl.pointerMove(p('touch', c(6), c(7), { buttons: 0 }));
    ctl.pointerMove(p('touch', c(6), c(7), { buttons: 1 }));
    expect(env.actions).toEqual([
      { type: 'hover', tx: 2, ty: 3 },
      { type: 'hover', tx: 4, ty: 5 },
    ]);
  });

  it('no hover while the pen is drawing', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('pen', c(1), c(0)));
    expect(of(env.actions, 'hover')).toEqual([]);
  });
});

describe('touch', () => {
  it('one finger defers the stroke until it moves 6 px, then flushes buffered tiles', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(0), c(0)));
    ctl.pointerMove(p('touch', c(0) + 5, c(0)));
    expect(env.actions).toEqual([]);
    env.t = 20;
    ctl.pointerMove(p('touch', c(2), c(0)));
    expect(types(env.actions)[0]).toBe('strokeStart');
    expect(strokeTiles(env.actions).map(key)).toEqual(['0,0', '1,0', '2,0']);
    ctl.pointerMove(p('touch', c(3), c(0)));
    ctl.pointerUp(p('touch', c(3), c(0), { buttons: 0 }));
    expect(strokeTiles(env.actions).map(key)).toEqual(['0,0', '1,0', '2,0', '3,0']);
    expect(types(env.actions).at(-1)).toBe('strokeEnd');
  });

  it('a still finger starts painting after 120 ms via tick', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(1), c(1)));
    env.t = 119;
    ctl.tick();
    expect(env.actions).toEqual([]);
    ctl.tick(120);
    expect(env.actions).toEqual([{ type: 'strokeStart' }, { type: 'strokeTiles', tiles: [{ tx: 1, ty: 1 }] }]);
  });

  it('a quick one-finger tap still paints its tile', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(1), c(1)));
    env.t = 50;
    ctl.pointerUp(p('touch', c(1), c(1), { buttons: 0 }));
    expect(env.actions).toEqual([
      { type: 'strokeStart' },
      { type: 'strokeTiles', tiles: [{ tx: 1, ty: 1 }] },
      { type: 'strokeEnd' },
    ]);
  });

  it('second finger within 120 ms emits no strokeTiles', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(0), c(0), { pointerId: 10 }));
    env.t = 50;
    ctl.pointerMove(p('touch', c(0) + 3, c(0), { pointerId: 10 }));
    env.t = 80;
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 11 }));
    env.t = 200;
    ctl.tick();
    ctl.pointerMove(p('touch', c(0) + 40, c(0), { pointerId: 10 }));
    ctl.pointerUp(p('touch', c(0) + 40, c(0), { pointerId: 10, buttons: 0 }));
    ctl.pointerUp(p('touch', c(5), c(5), { pointerId: 11, buttons: 0 }));
    const t = types(env.actions);
    expect(t).not.toContain('strokeTiles');
    expect(t).not.toContain('strokeStart');
    expect(t).not.toContain('strokeCancel');
  });

  it('second finger after deferred start emits strokeCancel', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(3), c(3), { pointerId: 10 }));
    env.t = 130;
    ctl.tick();
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles']);
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 11 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeCancel']);
    ctl.pointerMove(p('touch', c(6), c(3), { pointerId: 10 }));
    ctl.pointerUp(p('touch', c(6), c(3), { pointerId: 10, buttons: 0 }));
    ctl.pointerUp(p('touch', c(5), c(5), { pointerId: 11, buttons: 0 }));
    const after = types(env.actions).slice(3);
    expect(after).not.toContain('strokeTiles');
    expect(after).not.toContain('strokeEnd');
  });

  it('two fingers emit pan (centroid delta) and zoom (distance ratio at centroid)', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', 100, 100, { pointerId: 10 }));
    ctl.pointerDown(p('touch', 200, 100, { pointerId: 11 }));
    // finger 11 moves right by 100: centroid 150 -> 200, distance 100 -> 200
    ctl.pointerMove(p('touch', 300, 100, { pointerId: 11 }));
    expect(env.actions).toEqual([
      { type: 'pan', dx: -50, dy: 0 },
      { type: 'zoom', factor: 2, sx: 200, sy: 100 },
    ]);
  });

  it('pinch keeps the world point between the fingers under them', () => {
    const { env, ctl } = setup('paint', { applyCamera: true });
    const world = (sx: number, sy: number) => ({ x: env.cam.x + sx / env.cam.scale, y: env.cam.y + sy / env.cam.scale });
    ctl.pointerDown(p('touch', 100, 100, { pointerId: 10 }));
    ctl.pointerDown(p('touch', 300, 300, { pointerId: 11 }));
    const before = world(200, 200);
    ctl.pointerMove(p('touch', 60, 80, { pointerId: 10 }));
    ctl.pointerMove(p('touch', 420, 340, { pointerId: 11 }));
    const after = world(240, 210);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('after a pinch, the remaining finger does not paint', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', 100, 100, { pointerId: 10 }));
    ctl.pointerDown(p('touch', 200, 100, { pointerId: 11 }));
    ctl.pointerUp(p('touch', 200, 100, { pointerId: 11, buttons: 0 }));
    env.actions.length = 0;
    ctl.pointerMove(p('touch', 300, 300, { pointerId: 10 }));
    ctl.tick(1000);
    ctl.pointerUp(p('touch', 300, 300, { pointerId: 10, buttons: 0 }));
    expect(env.actions).toEqual([]);
    // a fresh finger afterwards paints again
    ctl.pointerDown(p('touch', c(1), c(1), { pointerId: 12 }));
    ctl.pointerUp(p('touch', c(1), c(1), { pointerId: 12, buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
  });
});

describe('palm rejection', () => {
  it('touch during pen stroke and 400 ms after pen up emits nothing; at 600 ms it paints', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(3), c(3)));
    ctl.pointerMove(p('pen', c(4), c(3)));
    const penActions = env.actions.length;
    // palm during the stroke, including a would-be pinch
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 20 }));
    ctl.pointerDown(p('touch', c(8), c(8), { pointerId: 21 }));
    ctl.pointerMove(p('touch', c(9), c(9), { pointerId: 21 }));
    ctl.tick(300);
    ctl.pointerUp(p('touch', c(5), c(5), { pointerId: 20, buttons: 0 }));
    ctl.pointerUp(p('touch', c(9), c(9), { pointerId: 21, buttons: 0 }));
    expect(env.actions.length).toBe(penActions);
    env.t = 1000;
    ctl.pointerUp(p('pen', c(4), c(3), { buttons: 0 }));
    const afterPen = env.actions.length;
    // 400 ms after pen up; the resting palm stays ignored even after the window closes
    env.t = 1400;
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 22 }));
    env.t = 1700;
    ctl.pointerMove(p('touch', c(7), c(5), { pointerId: 22 }));
    ctl.tick();
    ctl.pointerUp(p('touch', c(7), c(5), { pointerId: 22, buttons: 0 }));
    expect(env.actions.length).toBe(afterPen);
    // 600 ms after pen up
    env.t = 1600;
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 23 }));
    env.t = 1730;
    ctl.tick();
    ctl.pointerUp(p('touch', c(5), c(5), { pointerId: 23, buttons: 0 }));
    expect(env.actions.slice(afterPen)).toEqual([
      { type: 'strokeStart' },
      { type: 'strokeTiles', tiles: [{ tx: 5, ty: 5 }] },
      { type: 'strokeEnd' },
    ]);
  });

  it('pen landing during a touch stroke cancels it and draws with the pen', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', c(5), c(5)));
    ctl.tick(150);
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles']);
    ctl.pointerDown(p('pen', c(0), c(0)));
    ctl.pointerMove(p('touch', c(8), c(5)));
    ctl.pointerUp(p('pen', c(0), c(0), { buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeCancel', 'strokeStart', 'strokeTiles', 'strokeEnd']);
    expect(strokeTiles(env.actions.slice(3))).toEqual([{ tx: 0, ty: 0 }]);
  });
});

describe('mouse', () => {
  it('wheel emits zoom at cursor', () => {
    const { env, ctl } = setup();
    ctl.wheel({ deltaY: 100, clientX: 321, clientY: 123, ctrlKey: false });
    ctl.wheel({ deltaY: -250, clientX: 10, clientY: 20, ctrlKey: true });
    expect(env.actions.length).toBe(2);
    const [a, b] = of(env.actions, 'zoom');
    expect(a.sx).toBe(321);
    expect(a.sy).toBe(123);
    expect(a.factor).toBeCloseTo(1 / 1.1, 10);
    expect(b.sx).toBe(10);
    expect(b.sy).toBe(20);
    expect(b.factor).toBeCloseTo(Math.pow(1.1, 2.5), 10);
  });

  it('space+drag pans', () => {
    const { env, ctl } = setup('paint');
    ctl.key({ code: 'Space', down: true });
    ctl.pointerDown(p('mouse', 100, 100));
    ctl.pointerMove(p('mouse', 110, 105));
    ctl.pointerUp(p('mouse', 110, 105, { buttons: 0 }));
    ctl.key({ code: 'Space', down: false });
    expect(env.actions).toEqual([{ type: 'pan', dx: -10, dy: -5 }]);
    // without space the same click paints
    ctl.pointerDown(p('mouse', 100, 100));
    ctl.pointerUp(p('mouse', 100, 100, { buttons: 0 }));
    expect(types(env.actions).slice(1)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
  });

  it('middle-button drag pans in any mode', () => {
    const { env, ctl } = setup('rect');
    ctl.pointerDown(p('mouse', 100, 100, { button: 1, buttons: 4 }));
    ctl.pointerMove(p('mouse', 90, 130, { buttons: 4 }));
    ctl.pointerUp(p('mouse', 90, 130, { button: 1, buttons: 0 }));
    expect(env.actions).toEqual([{ type: 'pan', dx: 10, dy: -30 }]);
  });
});

describe('edge auto-scroll', () => {
  it('stroke near right edge emits positive dx pan', () => {
    const { env, ctl } = setup('paint', { applyCamera: true });
    ctl.pointerDown(p('pen', c(15), c(12)));
    ctl.pointerMove(p('pen', 980, c(12))); // within 40 px of the 1000 px right edge
    const startTiles = strokeTiles(env.actions).length;
    env.t = 100;
    ctl.tick();
    const pans = of(env.actions, 'pan');
    expect(pans.length).toBe(1);
    expect(pans[0].dx).toBeCloseTo(60, 6); // 600 px/s * 0.1 s
    expect(pans[0].dy).toBe(0);
    env.t = 200;
    ctl.tick();
    expect(of(env.actions, 'pan').length).toBe(2);
    // the camera moved 120 screen px = 60 world px, so the pointer now sits over a further tile
    const tiles = strokeTiles(env.actions);
    expect(tiles.length).toBeGreaterThan(startTiles);
    expect(tiles.at(-1)).toEqual({ tx: Math.floor((60 + 980 / 2) / 16), ty: 12 });
    expect(new Set(tiles.map(key)).size).toBe(tiles.length);
  });

  it('scrolls toward the top-left corner with negative dx and dy', () => {
    const { env, ctl } = setup('rect');
    ctl.pointerDown(p('mouse', 500, 400));
    ctl.pointerMove(p('mouse', 10, 20));
    env.t = 50;
    ctl.tick();
    const pan = of(env.actions, 'pan')[0];
    expect(pan.dx).toBeCloseTo(-30, 6);
    expect(pan.dy).toBeCloseTo(-30, 6);
  });

  it('no auto-scroll away from the edges, in pan mode, or after the stroke ends', () => {
    const { env, ctl } = setup('paint');
    ctl.pointerDown(p('pen', 500, 400));
    ctl.tick(100);
    ctl.pointerUp(p('pen', 980, 400, { buttons: 0 }));
    ctl.tick(200);
    env.mode = 'pan';
    ctl.pointerDown(p('pen', 980, 400));
    ctl.tick(300);
    ctl.tick(400);
    expect(of(env.actions, 'pan')).toEqual([]);
  });

  it('a started touch stroke near the bottom edge scrolls down', () => {
    const { env, ctl } = setup('paint');
    ctl.pointerDown(p('touch', 500, 400));
    ctl.pointerMove(p('touch', 500, 790)); // moved >= 6 px: stroke starts, enters the edge zone
    env.t = 200;
    ctl.tick();
    expect(of(env.actions, 'pan')).toEqual([{ type: 'pan', dx: 0, dy: 120 }]);
  });

  it('a pending touch does not auto-scroll', () => {
    const { env, ctl } = setup('paint');
    ctl.pointerDown(p('touch', 995, 400));
    env.t = 50;
    ctl.tick();
    expect(env.actions).toEqual([]);
  });
});

describe('rect mode details', () => {
  it('rect + touch: no preview while deferred, preview at start, strokeCancel on a second finger after start', () => {
    const { env, ctl } = setup('rect');
    ctl.pointerDown(p('touch', c(3), c(3), { pointerId: 10 }));
    ctl.pointerMove(p('touch', c(3) + 3, c(3), { pointerId: 10 }));
    expect(env.actions).toEqual([]);
    ctl.tick(120);
    expect(env.actions).toEqual([{ type: 'strokeStart' }, { type: 'rectPreview', tiles: [{ tx: 3, ty: 3 }] }]);
    ctl.pointerMove(p('touch', c(5), c(4), { pointerId: 10 }));
    expect(env.actions.at(-1)).toEqual({ type: 'rectPreview', tiles: tileRect({ tx: 3, ty: 3 }, { tx: 5, ty: 4 }) });
    ctl.pointerDown(p('touch', c(8), c(8), { pointerId: 11 }));
    expect(types(env.actions).at(-1)).toBe('strokeCancel');
    const n = env.actions.length;
    ctl.pointerUp(p('touch', c(5), c(4), { pointerId: 10, buttons: 0 }));
    ctl.pointerUp(p('touch', c(8), c(8), { pointerId: 11, buttons: 0 }));
    expect(types(env.actions.slice(n))).not.toContain('strokeTiles');
    expect(types(env.actions.slice(n))).not.toContain('strokeEnd');
  });

  it('rect edge-scroll: preview and final strokeTiles cover the extended corner', () => {
    const { env, ctl } = setup('rect', { applyCamera: true });
    ctl.pointerDown(p('pen', c(15), c(12)));
    ctl.pointerMove(p('pen', 980, c(12)));
    env.t = 100;
    ctl.tick();
    env.t = 200;
    ctl.tick(); // camera moved 60 world px: pointer now over tile floor((60 + 490) / 16) = 34
    const expected = tileRect({ tx: 15, ty: 12 }, { tx: 34, ty: 12 });
    expect(of(env.actions, 'rectPreview').at(-1)!.tiles).toEqual(expected);
    ctl.pointerUp(p('pen', 980, c(12), { buttons: 0 }));
    expect(of(env.actions, 'strokeTiles')).toEqual([{ type: 'strokeTiles', tiles: expected }]);
  });
});

describe('robustness', () => {
  it('a stray third finger lifting does not end the pinch', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', 100, 100, { pointerId: 10 }));
    ctl.pointerDown(p('touch', 200, 100, { pointerId: 11 }));
    ctl.pointerDown(p('touch', 400, 400, { pointerId: 12 }));
    ctl.pointerUp(p('touch', 400, 400, { pointerId: 12, buttons: 0 }));
    ctl.pointerMove(p('touch', 300, 100, { pointerId: 11 }));
    expect(env.actions).toEqual([
      { type: 'pan', dx: -50, dy: 0 },
      { type: 'zoom', factor: 2, sx: 200, sy: 100 },
    ]);
  });

  it('a pen move with buttons===0 during a stroke ends it like an up', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(3), c(3)));
    ctl.pointerMove(p('pen', c(4), c(3)));
    ctl.pointerMove(p('pen', c(6), c(3), { buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeDrag', 'strokeTiles', 'strokeTiles', 'strokeEnd']);
    expect(strokeTiles(env.actions).map(key)).toEqual(['3,3', '4,3', '5,3', '6,3']);
    ctl.pointerMove(p('pen', c(7), c(3), { buttons: 0 }));
    expect(env.actions.at(-1)).toEqual({ type: 'hover', tx: 7, ty: 3 });
  });

  it('a mouse move with buttons===0 during a middle drag ends the drag', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('mouse', 100, 100, { button: 1, buttons: 4 }));
    ctl.pointerMove(p('mouse', 90, 100, { buttons: 4 }));
    ctl.pointerMove(p('mouse', 50, 100, { buttons: 0 }));
    ctl.pointerMove(p('mouse', 40, 100, { buttons: 0 }));
    expect(types(env.actions)).toEqual(['pan', 'hover']);
    // and the next left press paints
    ctl.pointerDown(p('mouse', c(3), c(3)));
    ctl.pointerUp(p('mouse', c(3), c(3), { buttons: 0 }));
    expect(types(env.actions).slice(2)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
  });

  it('a new pen pointerdown with a different id cancels a stale pen stroke and starts fresh', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('pen', c(3), c(3), { pointerId: 2 }));
    ctl.pointerMove(p('pen', c(4), c(3), { pointerId: 2 }));
    ctl.pointerDown(p('pen', c(8), c(8), { pointerId: 3 }));
    ctl.pointerUp(p('pen', c(8), c(8), { pointerId: 3, buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeDrag', 'strokeTiles', 'strokeCancel', 'strokeStart', 'strokeTiles', 'strokeEnd']);
    expect(strokeTiles(env.actions.slice(5))).toEqual([{ tx: 8, ty: 8 }]);
    // palm window comes from the new pen's up only; the stale id no longer counts as a pen down
    env.t = 600;
    ctl.pointerDown(p('touch', c(5), c(5)));
    ctl.tick(800);
    expect(types(env.actions).slice(8)).toEqual(['strokeStart', 'strokeTiles']);
  });

  it('reset cancels an active stroke and clears pen, palm and space state', () => {
    const { env, ctl } = setup();
    ctl.key({ code: 'Space', down: true });
    ctl.pointerDown(p('pen', c(3), c(3)));
    ctl.reset();
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeCancel']);
    // no stuck pen => touch paints immediately (no palm window)
    ctl.pointerDown(p('touch', c(5), c(5)));
    ctl.pointerUp(p('touch', c(5), c(5), { buttons: 0 }));
    expect(types(env.actions).slice(3)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
    // space was cleared => left mouse paints instead of panning
    ctl.pointerDown(p('mouse', c(1), c(1)));
    ctl.pointerUp(p('mouse', c(1), c(1), { buttons: 0 }));
    expect(types(env.actions).slice(6)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
  });

  it('reset clears a pinch and a deferred touch silently', () => {
    const { env, ctl } = setup();
    ctl.pointerDown(p('touch', 100, 100, { pointerId: 10 }));
    ctl.pointerDown(p('touch', 200, 100, { pointerId: 11 }));
    ctl.reset();
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 12 }));
    ctl.reset();
    expect(env.actions).toEqual([]);
    ctl.pointerDown(p('touch', c(5), c(5), { pointerId: 13 }));
    ctl.pointerUp(p('touch', c(5), c(5), { pointerId: 13, buttons: 0 }));
    expect(types(env.actions)).toEqual(['strokeStart', 'strokeTiles', 'strokeEnd']);
  });
});
