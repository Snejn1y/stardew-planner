// Manual check: serve a build made with BASE_PATH under that sub-path and verify the app boots, caches offline and has no 404s.
// Usage: BASE_PATH=/sfp-test/ npm run build && BASE_PATH=/sfp-test/ node tools/check-subpath.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.env.BASE_PATH ?? '/';
// Dedicated port (not the e2e one) and no shell: srv.kill() must kill vite itself, not a wrapper shell (it leaked on Windows).
const port = 4180;
const origin = `http://localhost:${port}`;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const srv = spawn(process.execPath, [viteBin, 'preview', '--strictPort', '--port', String(port)], { stdio: 'ignore', env: process.env });
const fail = (m) => { console.error('FAIL', m); srv.kill(); process.exit(1); };
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(origin + base)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 300)); }
  for (const p of ['', 'manifest.webmanifest', 'sw.js', 'apple-touch-icon.png', 'game-data/stardew/catalog.json', 'game-data/stardew/farms/standard.json', 'game-data/stardew/textures/TileSheets/bushes.png']) {
    const r = await fetch(`${origin}${base}${p}`);
    if (!r.ok) fail(`${p} -> ${r.status}`);
  }
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const bad = [];
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await page.goto(origin + base);
  await page.locator('canvas[data-scene][data-ready="true"]').waitFor({ timeout: 30000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
  for (let i = 0; i < 60; i++) {
    const n = await page.evaluate(async () => { let t = 0; for (const k of await caches.keys()) t += (await (await caches.open(k)).keys()).filter((r) => r.url.includes('game-data')).length; return t; });
    if (n > 5) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('canvas[data-scene][data-ready="true"]').waitFor({ timeout: 30000 });
  if (bad.length) fail(bad.join('\n'));
  await browser.close();
  console.log('OK: boots, 0 bad responses, reloads offline under', base);
} catch (e) { fail(e); }
srv.kill();
process.exit(0);
