/** Safari gesture hardening: no page pinch-zoom or double-tap zoom, on the map host and (fallback) on the document. */
export function installGestureGuards(host: HTMLElement, signal: AbortSignal) {
  const stop = (e: Event) => e.preventDefault();
  const o = { signal, passive: false } as const;
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) { host.addEventListener(t, stop, o); document.addEventListener(t, stop, o); }
  host.addEventListener('dblclick', stop, o);
}
