/**
 * window.__planner debug hook (e2e and manual testing). Installed only in dev or with ?debug=1.
 * placeMany(n) adds n placements of a cheap 1x1 item over map tiles that look placeable, without rule checks.
 */
import type { Camera } from '../../core/grid/camera';
import type { Catalog, FarmMap } from '../data/types';
import { indexPlan, type Plan } from '../plan/model';
import { isPermanentBushAt, isTilePlaceable } from '../rules/tiles';
import type { Scene } from './scene';

export interface PlannerDebug {
  scene: Scene;
  plan(): Plan;
  placeMany(n: number): void;
  count(): number;
  camera(): Camera;
  setCamera(cam: Camera): void;
}

const CHEAP_ITEM = '(O)599'; // Sprinkler: one 16x16 sprite

export function debugEnabled(): boolean {
  return import.meta.env.DEV || new URLSearchParams(location.search).get('debug') === '1';
}

export function installDebugHook(scene: Scene, map: FarmMap, catalog: Catalog, initial: Plan): void {
  let plan = initial;
  let next = 0;
  const hook: PlannerDebug = {
    scene,
    plan: () => plan,
    placeMany(n) {
      const itemId = catalog.items.some((i) => i.id === CHEAP_ITEM)
        ? CHEAP_ITEM
        : catalog.items.find((i) => i.layer === 'main' && i.footprint.w === 1 && i.footprint.h === 1)!.id;
      const index = indexPlan(plan, catalog);
      const free: [number, number][] = [];
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          if (isTilePlaceable(map, x, y, false) && !map.hasBuildingsTile[y * map.width + x]
            && !isPermanentBushAt(map, x, y) && !index.at('main', x, y)) free.push([x, y]);
        }
      }
      if (free.length === 0) return;
      // Spread over the farm: step through the free tiles with a stride coprime to their count.
      let stride = Math.max(1, Math.floor(free.length / Math.max(1, n)) || 1) + 7919;
      while (gcd(stride, free.length) !== 1) stride++;
      const added = [];
      for (let i = 0; i < n; i++) {
        const [x, y] = free[(i * stride) % free.length];
        added.push({ uid: `debug-${next++}`, itemId, x, y });
      }
      plan = { ...plan, placements: [...plan.placements, ...added] };
      scene.setPlan(plan, []);
    },
    count: () => scene.placementCount,
    camera: () => scene.camera,
    setCamera: (cam) => scene.setCamera(cam),
  };
  (window as unknown as { __planner: PlannerDebug }).__planner = hook;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}
