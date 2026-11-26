/** Bottom toolbar: select, eraser, eyedropper, rectangle, ✋ (+ frame/fill while the rectangle is on), then the pinned-item strip, then the catalog button. */
import type { ReactNode } from 'react';
import { EraseIcon, EyedropperIcon, FillIcon, FrameIcon, GridIcon, RectIcon, RotateIcon, SelectIcon, TrashIcon } from './icons';
import { ItemStrip } from './ItemStrip';
import { isMovableOnly } from '../stardew/rules/world';
import { usePlanner, useStore, type AppState } from './store';
import { T } from './text';

/** Only what the toolbar shows: plan changes (stroke batches) never re-render it. */
export const toolbarSlice = (st: AppState) => ({
  mode: st.mode, selection: st.selection, rectVariant: st.rectVariant, selectedItem: st.selectedItem,
  // The rotation the rotate button counts from: the tool's turn, or the one selected placement's (changes on rotate).
  turnedItem: st.mode === 'select'
    ? (st.selection.length === 1 ? st.plan.placements.find((p) => p.uid === st.selection[0])?.itemId ?? null : null)
    : st.mode === 'paint' || st.mode === 'rect' ? st.placeItem : null,
});

export function Toolbar({ onOpenCatalog }: { onOpenCatalog(): void }) {
  const s = usePlanner();
  const { mode, selection, rectVariant, selectedItem, turnedItem } = useStore(toolbarSlice);
  // Farmhouse/Greenhouse can be moved but not deleted: no delete button for them alone.
  const selected = selection.length ? s.selectedPlacements() : [];
  const deletable = selected.some((p) => !isMovableOnly(s.item(p.itemId)));
  const rotatable = mode === 'select' ? s.canRotateSelected() : (mode === 'paint' || mode === 'rect') && (s.item(selectedItem)?.rotations?.length ?? 0) > 1;
  // "2/4": which of the item's rotations is on now (the tool's next placement, or the selected item).
  const rots = turnedItem ? s.item(turnedItem)?.rotations : undefined;
  const turn = rotatable && rots && turnedItem ? `${rots.indexOf(turnedItem) + 1}/${rots.length}` : null;
  const toolBtn = (label: string, active: boolean, onClick: () => void, icon: ReactNode, extra = '', name = label) => (
    <button type="button" className={`tool-btn${active ? ' is-active' : ''}${extra}`} aria-pressed={active} aria-label={name}
      title={name} onClick={onClick}>{icon}<span className="tool-label">{label}</span></button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label={T.tools}>
      <div className="tool-group">
        {toolBtn(T.select, mode === 'select', () => s.toggleTool('select'), <SelectIcon />)}
        {toolBtn(T.erase, mode === 'erase', () => s.toggleTool('erase'), <EraseIcon />)}
        {toolBtn(T.pick, mode === 'pick', () => s.toggleTool('pick'), <EyedropperIcon />, '', T.pickHint)}
        {toolBtn(T.rect, mode === 'rect', s.toggleRect, <RectIcon />, '', T.rectHint)}
        {toolBtn(T.pan, mode === 'pan', s.togglePan, <span className="hand" aria-hidden="true">✋</span>)}
        {mode === 'select' && selected.length > 1 && <span className="sel-count" role="status">{T.selectedCount(selected.length)}</span>}
        {rotatable && (
          <button type="button" className="tool-btn is-rotate" aria-label={T.rotateHint} title={T.rotateHint} onClick={s.rotate}>
            <RotateIcon /><span className="tool-label">{turn ? `${T.rotate} ${turn}` : T.rotate}</span>
          </button>
        )}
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
