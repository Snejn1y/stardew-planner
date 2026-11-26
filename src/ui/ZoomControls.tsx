/** +, − and "whole farm" buttons, and the grid toggle. */
import { FitIcon, GridLinesIcon, MinusIcon, PlusIcon } from './icons';
import { usePlanner, useStore } from './store';
import { T } from './text';

export function ZoomControls({ onZoom, onFit }: { onZoom(factor: number): void; onFit(): void }) {
  const store = usePlanner();
  const showGrid = useStore((s) => s.showGrid);
  return (
    <div className="zoom" data-overlay="">
      <button type="button" className="icon-btn" aria-label={T.zoomIn} title={T.zoomIn} onClick={() => onZoom(1.25)}><PlusIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.zoomOut} title={T.zoomOut} onClick={() => onZoom(1 / 1.25)}><MinusIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.fit} title={T.fit} onClick={onFit}><FitIcon /></button>
      <button type="button" className={`icon-btn${showGrid ? ' is-active' : ''}`} aria-label={T.grid} title={T.grid}
        aria-pressed={showGrid} onClick={() => store.setShowGrid(!showGrid)}><GridLinesIcon /></button>
    </div>
  );
}
