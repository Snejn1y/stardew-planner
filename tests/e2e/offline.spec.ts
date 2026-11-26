import { test, expect } from '@playwright/test';

// Service workers are not reliably available in Playwright's WebKit, so this runs on desktop Chromium only.
test.skip(({ browserName }) => browserName !== 'chromium', 'service worker + offline context: chromium only');

test('the app reloads and renders the farm while offline', async ({ page, context }) => {
  await page.goto('/');
  const scene = page.locator('canvas[data-scene]');
  await expect(scene).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });

  // Wait for the service worker to be active, controlling this page and to have warmed the game data.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((r) => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }));
    }
  });
  await expect.poll(() => page.evaluate(async () => {
    const keys = await caches.keys();
    const n = (await Promise.all(keys.map(async (k) => (await (await caches.open(k)).keys()).filter((r) => r.url.includes('game-data')).length)));
    return n.reduce((a, b) => a + b, 0);
  }), { timeout: 30_000 }).toBeGreaterThan(5);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Інструменти' })).toBeVisible();
  await expect(scene).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
});
