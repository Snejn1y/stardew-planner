// Minimal bootstrap (Task 12): one farm scene with a fitted camera. Task 13 replaces it with the real UI.
import { createRoot } from 'react-dom/client';
import { useEffect, useRef } from 'react';
import { fitCamera, TILE } from './core/grid/camera';
import { loadCatalog, loadFarm } from './stardew/data/load';
import type { FarmTypeId, Season } from './stardew/data/types';
import { newPlan } from './stardew/plan/model';
import { debugEnabled, installDebugHook } from './stardew/render/debug';
import { Minimap } from './stardew/render/minimap';
import { Scene } from './stardew/render/scene';

const FARMS: FarmTypeId[] = ['standard', 'riverland', 'forest', 'hilltop', 'wilderness', 'fourcorners', 'beach', 'meadowlands'];
const SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter'];

function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const farm = FARMS.find((f) => f === q.get('farm')) ?? 'standard';
    const season = SEASONS.find((s) => s === q.get('season')) ?? 'spring';
    let scene: Scene | undefined;
    let minimap: Minimap | undefined;
    let cancelled = false;
    void (async () => {
      const [map, catalog] = await Promise.all([loadFarm(farm), loadCatalog()]);
      const canvas = canvasRef.current!;
      if (cancelled) return;
      scene = new Scene(canvas, catalog);
      const plan = { ...newPlan(farm, map, catalog), season };
      const view = { w: canvas.clientWidth, h: canvas.clientHeight };
      let cam = fitCamera(map.width * TILE, map.height * TILE, view.w, view.h);
      const mini = minimap = new Minimap(miniRef.current!);
      mini.onJump((wx, wy) => {
        cam = { ...cam, x: wx - view.w / cam.scale / 2, y: wy - view.h / cam.scale / 2 };
        scene!.setCamera(cam);
        mini.update(map, season, plan, cam, view);
      });
      scene.setCamera(cam);
      scene.setPlan(plan, []);
      mini.update(map, season, plan, cam, view);
      if (debugEnabled()) installDebugHook(scene, map, catalog, plan);
      await scene.setFarm(map, season);
    })();
    return () => { cancelled = true; scene?.destroy(); minimap?.destroy(); };
  }, []);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <h1 style={{ margin: 0, padding: '4px 8px', font: '600 14px system-ui, sans-serif' }}>Stardew Farm Planner</h1>
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
        <canvas ref={miniRef} width={160} height={160}
          style={{ position: 'absolute', right: 8, bottom: 8, width: 160, height: 160, background: '#000a' }} />
      </div>
    </div>
  );
}

document.body.style.cssText = 'margin:0;background:#1b1b1b;color:#eee';
createRoot(document.getElementById('root')!).render(<App />);
