/**
 * Service worker registration, update notification and cache warm-up.
 * A new worker waits; the user applies it from the in-app banner (never mid-stroke) or it takes over on a later launch.
 */
import { registerSW } from 'virtual:pwa-register';
import { outdatedDataCaches, shouldCheckForUpdate } from './update';

const GAME_DATA = `${import.meta.env.BASE_URL}game-data/`;
const SEASONS = ['spring', 'summer', 'fall', 'winter'];

let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();
let needRefresh = false;

/** Subscribe to "a new version is waiting"; returns unsubscribe. Fires immediately if already waiting. */
export function onUpdateAvailable(cb: () => void): () => void {
  listeners.add(cb);
  if (needRefresh) cb();
  return () => { listeners.delete(cb); };
}

/** Activates the waiting worker and reloads. */
export function applyServiceWorkerUpdate(): void { void applyUpdate?.(true); }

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

async function cleanOldDataCaches() {
  try {
    for (const n of outdatedDataCaches(await caches.keys(), __GAME_DATA_VERSION__)) await caches.delete(n);
  } catch { /* cache storage unavailable */ }
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  let lastCheck = Date.now();
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() { needRefresh = true; listeners.forEach((l) => l()); },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return;
        if (!shouldCheckForUpdate(lastCheck, Date.now())) return;
        lastCheck = Date.now();
        void reg.update().catch(() => { /* offline */ });
      });
    },
  });
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn) : setTimeout(fn, 2000));
  void navigator.serviceWorker.ready.then(() => {
    const go = () => idle(() => { void cleanOldDataCaches(); if (navigator.onLine) void warm(); });
    if (navigator.serviceWorker.controller) go();
    else navigator.serviceWorker.addEventListener('controllerchange', go, { once: true });
  });
}
