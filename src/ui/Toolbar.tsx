/** Bottom toolbar: select, eraser, rectangle, ✋ (+ frame/fill while the rectangle is on), then the pinned-item strip, then the catalog button. */
import type { ReactNode } from 'react';
import { EraseIcon, FillIcon, FrameIcon, GridIcon, RectIcon, SelectIcon, TrashIcon } from './icons';
import { ItemStrip } from './ItemStrip';
import { isMovableOnly } from '../stardew/rules/world';
import { usePlanner, useStore, type AppState } from './store';
import { T } from './text';

/** Only what the toolbar shows: plan changes (stroke batches) never re-render it. */
export const toolbarSlice = (st: AppState) => ({
  mode: st.mode, selection: st.selection, rectVariant: st.rectVariant,
});

export function Toolbar({ onOpenCatalog }: { onOpenCatalog(): void }) {
  const s = usePlanner();
  const { mode, selection, rectVariant } = useStore(toolbarSlice);
  // Farmhouse/Greenhouse can be moved but not deleted: no delete button for them.
  const selected = selection ? s.selectedPlacement() : undefined;
  const deletable = !!selected && !isMovableOnly(s.item(selected.itemId));
  const toolBtn = (label: string, active: boolean, onClick: () => void, icon: ReactNode, extra = '', name = label) => (
    <button type="button" className={`tool-btn${active ? ' is-active' : ''}${extra}`} aria-pressed={active} aria-label={name}
      title={name} onClick={onClick}>{icon}<span className="tool-label">{label}</span></button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label={T.tools}>
      <div className="tool-group">
        {toolBtn(T.select, mode === 'select', () => s.toggleTool('select'), <SelectIcon />)}
        {toolBtn(T.erase, mode === 'erase', () => s.toggleTool('erase'), <EraseIcon />)}
        {toolBtn(T.rect, mode === 'rect', s.toggleRect, <RectIcon />, '', T.rectHint)}
        {toolBtn(T.pan, mode === 'pan', s.togglePan, <span className="hand" aria-hidden="true">✋</span>)}
        {mode === 'select' && deletable && (
          <button type="button" className="tool-btn is-danger" aria-label={T.remove} title={T.remove} onClick={s.deleteSelected}>
            <TrashIcon /><span className="tool-label">{T.remove}</span>
          </button>
        )}
        {mode === 'rect' && (
          <div className="rect-variants" role="group" aria-label={T.rectVariant}>
            {toolBtn(T.rectOutline, rectVariant === 'outline', () => s.setRectVariant('outline'), <FrameIcon />, ' is-compact')}
            {toolBtn(T.rectFill, rectVariant === 'fill', () => s.setRectVariant('fill'), <FillIcon />, ' is-compact')}
          </div>
        )}
      </div>
      <ItemStrip />
      <button type="button" className="tool-btn catalog-btn" aria-label={T.catalog} title={T.catalog} onClick={onOpenCatalog}>
        <GridIcon /><span className="tool-label">{T.catalog}</span>
      </button>
    </div>
  );
}
