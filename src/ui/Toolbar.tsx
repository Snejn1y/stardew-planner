/** Bottom toolbar: select, eraser, rectangle, ✋, then favourites + recents, then the catalog button. */
import type { ReactNode } from 'react';
import type { CatalogItem } from '../stardew/data/types';
import { EraseIcon, GridIcon, RectIcon, SelectIcon, TrashIcon } from './icons';
import { ItemButton } from './ItemButton';
import { isMovableOnly } from '../stardew/rules/world';
import { usePlanner, useStore, type AppState } from './store';
import { T } from './text';

/** Only what the toolbar shows: plan changes (stroke batches) never re-render it. */
export const toolbarSlice = (st: AppState) => ({
  mode: st.mode, selectedItem: st.selectedItem, recents: st.recents, favourites: st.favourites, selection: st.selection,
});

export function Toolbar({ onOpenCatalog }: { onOpenCatalog(): void }) {
  const s = usePlanner();
  const { mode, selectedItem, favourites, recents, selection } = useStore(toolbarSlice);
  const byId = (id: string): CatalogItem | undefined => s.item(id);
  const favItems = favourites.map(byId).filter((i): i is CatalogItem => !!i);
  const recentItems = recents.filter((id) => !favourites.includes(id)).map(byId).filter((i): i is CatalogItem => !!i);
  // Farmhouse/Greenhouse can be moved but not deleted: no delete button for them.
  const selected = selection ? s.selectedPlacement() : undefined;
  const deletable = !!selected && !isMovableOnly(s.item(selected.itemId));
  const placing = mode === 'paint' || mode === 'rect';
  const toolBtn = (label: string, active: boolean, onClick: () => void, icon: ReactNode, extra = '') => (
    <button type="button" className={`tool-btn${active ? ' is-active' : ''}${extra}`} aria-pressed={active} aria-label={label}
      title={label} onClick={onClick}>{icon}<span className="tool-label">{label}</span></button>
  );
  const item = (i: CatalogItem) => (
    <ItemButton key={i.id} item={i} selected={i.id === selectedItem} favourite={favourites.includes(i.id)}
      className={placing ? '' : 'is-dimmed'} onSelect={s.selectItem} onToggleFavourite={s.toggleFavourite} />
  );
  return (
    <div className="toolbar" role="toolbar" aria-label={T.tools}>
      <div className="tool-group">
        {toolBtn(T.select, mode === 'select', () => s.toggleTool('select'), <SelectIcon />)}
        {toolBtn(T.erase, mode === 'erase', () => s.toggleTool('erase'), <EraseIcon />)}
        {toolBtn(T.rect, mode === 'rect', s.toggleRect, <RectIcon />)}
        {toolBtn(T.pan, mode === 'pan', s.togglePan, <span className="hand" aria-hidden="true">✋</span>)}
        {mode === 'select' && deletable && (
          <button type="button" className="tool-btn is-danger" aria-label={T.remove} title={T.remove} onClick={s.deleteSelected}>
            <TrashIcon /><span className="tool-label">{T.remove}</span>
          </button>
        )}
      </div>
      <div className="item-strip">
        {favItems.map(item)}
        {favItems.length > 0 && recentItems.length > 0 && <span className="strip-sep" aria-hidden="true" />}
        {recentItems.map(item)}
      </div>
      <button type="button" className="tool-btn catalog-btn" aria-label={T.catalog} title={T.catalog} onClick={onOpenCatalog}>
        <GridIcon /><span className="tool-label">{T.catalog}</span>
      </button>
    </div>
  );
}
