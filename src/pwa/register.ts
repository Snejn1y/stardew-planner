/**
 * Service worker registration and cache warm-up.
 * Updates are never applied mid-session: a new worker waits and takes over on the next launch.
 */
import { registerSW } from 'virtual:pwa-register';

const GAME_DATA = '/game-data/';
const SEASONS = ['spring', 'summer', 'fall', 'winter'];

/** Resource URLs the page loaded so far from game-data (these bypassed the worker on the very first visit). */
function loadedGameData(): string[] {
  return performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes(GAME_DATA));
}

/** Other seasons of the farm that is currently open: `farms/<id>/<season>-(above|below).png`. */
function otherSeasons(urls: string[]): string[] {
  const out: string[] = [];
  for (const u of urls) {
    const m = /^(.*\/farms\/[^/]+\/)(spring|summer|fall|winter)-(above|below)\.png$/.exec(u);
    if (m) for (const s of SEASONS) out.push(`${m[1]}${s}-${m[3]}.png`);
  }
  return out;
}

async function warm() {
  const urls = new Set(loadedGameData());
  for (const u of otherSeasons([...urls])) urls.add(u);
  for (const u of urls) {
    try { await fetch(u); } catch { return; } // offline or failed: stop quietly, the cache fills on use
  }
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  registerSW({ immediate: true });
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn) : setTimeout(fn, 2000));
  void navigator.serviceWorker.ready.then(() => {
    // The worker controls this page once it has claimed it (first visit) or already did (later visits).
    const go = () => idle(() => { if (navigator.onLine) void warm(); });
    if (navigator.serviceWorker.controller) go();
    else navigator.serviceWorker.addEventListener('controllerchange', go, { once: true });
  });
}
