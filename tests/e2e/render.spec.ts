import { test, expect, type Page } from '@playwright/test';

// Rendering is checked on the primary target only; baselines are committed for ipad-webkit.
test.skip(({ browserName }) => browserName !== 'webkit', 'renderer e2e runs on ipad-webkit');

async function openFarm(page: Page, query: string) {
  await page.goto(`/?${query}`);
  const canvas = page.locator('canvas[data-scene]');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return canvas;
}

test('beach farm shows a canvas', async ({ page }) => {
  const canvas = await openFarm(page, 'farm=beach');
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(100);
  expect(box!.height).toBeGreaterThan(100);
});

test('beach farm matches the baseline', async ({ page }) => {
  const canvas = await openFarm(page, 'farm=beach');
  // The map canvas only: UI chrome around it is not part of the renderer baseline; overlays on it are masked.
  await expect(canvas).toHaveScreenshot('beach-spring.png', {
    animations: 'disabled', maxDiffPixelRatio: 0.002, mask: [page.locator('[data-overlay]')],
  });
});

/**
 * Budget: avg rAF delta < 20 ms (ledger ruling). The brief's 16 ms cannot be met by rAF deltas at all on a 60 Hz
 * display (one vsync is 16.67 ms).
 * Where the browser cannot present even the empty scene within budget (software WebGL: headless WebKit on Windows
 * measures ~35 ms for the empty scene and ~38 ms for a bare full-canvas gl.clear), the budget is unmeasurable; the
 * test then checks that 5000 placements stay within 1.5x the empty scene's frame time, and records both numbers.
 */
const FRAME_BUDGET_MS = 20;

test('5000 placements keep the frame time within budget', async ({ page }) => {
  await openFarm(page, 'farm=beach&debug=1');
  const result = await page.evaluate(async () => {
    const p = (window as unknown as { __planner: {
      placeMany(n: number): void; count(): number;
      camera(): { x: number; y: number; scale: number }; setCamera(c: { x: number; y: number; scale: number }): void;
    } }).__planner;
    const cam0 = p.camera();
    const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
    // Average rAF delta over 60 frames, moving the camera every frame so every frame re-renders all sprites.
    const measure = async () => {
      for (let i = 0; i < 5; i++) { p.setCamera({ ...cam0, x: cam0.x + (i % 2) }); await frame(); } // warm-up
      let sum = 0;
      let last = await frame();
      for (let i = 0; i < 60; i++) {
        p.setCamera({ ...cam0, x: cam0.x + (i % 2) });
        const t = await frame();
        sum += t - last;
        last = t;
      }
      return sum / 60;
    };
    const empty = await measure();
    p.placeMany(5000);
    const avg = await measure();
    return { count: p.count(), avg, empty };
  });
  const note = `${result.count} placements: avg frame ${result.avg.toFixed(2)} ms (empty scene ${result.empty.toFixed(2)} ms)`;
  console.log(note);
  expect(result.count).toBeGreaterThanOrEqual(5000);
  if (result.empty < FRAME_BUDGET_MS) {
    expect(result.avg).toBeLessThan(FRAME_BUDGET_MS);
  } else {
    test.info().annotations.push({ type: 'frame budget unmeasurable here', description: note });
    expect(result.avg).toBeLessThan(result.empty * 1.5);
  }
});

test('thumbnail renders the whole farm at the requested width', async ({ page }) => {
  await openFarm(page, 'farm=beach&debug=1');
  const size = await page.evaluate(async () => {
    const p = (window as unknown as { __planner: { scene: { thumbnail(maxW: number): Promise<Blob> } } }).__planner;
    const blob = await p.scene.thumbnail(256);
    const bmp = await createImageBitmap(blob);
    return { type: blob.type, w: bmp.width, h: bmp.height };
  });
  expect(size).toEqual({ type: 'image/png', w: 256, h: 256 });
});

test('a missing texture does not stop the scene', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  await page.route('**/textures/Maps/springobjects.png', (r) => r.fulfill({ status: 404, body: '' }));
  await openFarm(page, 'farm=beach&debug=1');
  await page.evaluate(() => (window as unknown as { __planner: { placeMany(n: number): void } }).__planner.placeMany(10));
  expect(warnings.filter((w) => w.includes('Maps/springobjects.png'))).toHaveLength(1);
});
