/** Pure helpers for service worker updates and the game-data cache. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Throttle for registration.update() on returning to the app (iOS suspends instead of closing). */
export function shouldCheckForUpdate(lastCheck: number, now: number, interval = UPDATE_CHECK_INTERVAL_MS): boolean {
  return now - lastCheck >= interval;
}

/** Names of game-data caches that do not belong to the current data version. */
export function outdatedDataCaches(names: readonly string[], version: string): string[] {
  return names.filter((n) => n.startsWith('game-data') && n !== `game-data-${version}`);
}
