/** +, − and "whole farm" buttons. */
import { FitIcon, MinusIcon, PlusIcon } from './icons';
import { T } from './text';

export function ZoomControls({ onZoom, onFit }: { onZoom(factor: number): void; onFit(): void }) {
  return (
    <div className="zoom" data-overlay="">
      <button type="button" className="icon-btn" aria-label={T.zoomIn} title={T.zoomIn} onClick={() => onZoom(1.25)}><PlusIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.zoomOut} title={T.zoomOut} onClick={() => onZoom(1 / 1.25)}><MinusIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.fit} title={T.fit} onClick={onFit}><FitIcon /></button>
    </div>
  );
}
