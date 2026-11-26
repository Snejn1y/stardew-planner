/**
 * The toolbar's item strip: only the pinned items, in pin order. The selected item, when not pinned, shows first as
 * a dashed "temporary" slot with a pin button, until another item is selected. A long press on a pinned item opens
 * a small menu: move left, unpin, move right. An empty strip says how to pin.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CatalogItem } from '../stardew/data/types';
import { StarIcon } from './icons';
import { ItemButton } from './ItemButton';
import { usePlanner, useStore } from './store';
import { T } from './text';
import { useWheelScrollX } from './useWheelScrollX';

const stripSlice = (st: { mode: string; selectedItem: string | null; favourites: string[] }) => ({
  mode: st.mode, selectedItem: st.selectedItem, favourites: st.favourites,
});

export function ItemStrip() {
  const s = usePlanner();
  const { mode, selectedItem, favourites } = useStore(stripSlice);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useWheelScrollX(strip);
  const pinned = favourites.map((id) => s.item(id)).filter((i): i is CatalogItem => !!i);
  const selected = s.item(selectedItem);
  const temp = selected && !favourites.includes(selected.id) ? selected : undefined;
  const dim = mode === 'paint' || mode === 'rect' ? '' : ' is-dimmed';
  const menuItem = menuFor !== null && favourites.includes(menuFor) ? s.item(menuFor) : undefined;

  return (
    <div className="item-strip" ref={strip}>
      {temp && (
        <div className="strip-temp">
          <ItemButton item={temp} selected className={`is-temp${dim}`} onSelect={s.selectItem} />
          <button type="button" className="pin-btn" aria-label={T.pinItem(temp.name)} title={T.pinItem(temp.name)}
            onClick={() => s.toggleFavourite(temp.id)}><StarIcon filled={false} /></button>
        </div>
      )}
      {pinned.map((i) => (
        <span key={i.id} className="strip-slot" data-pin={i.id}>
          <ItemButton item={i} selected={i.id === selectedItem} className={dim.trim()} onSelect={s.selectItem}
            onLongPress={(id) => setMenuFor(id)} />
        </span>
      ))}
      {!temp && pinned.length === 0 && <p className="strip-empty">{T.stripEmpty}</p>}
      {menuItem && (
        <PinMenu item={menuItem} index={favourites.indexOf(menuItem.id)} count={favourites.length} onClose={() => setMenuFor(null)}
          onMove={(dir) => s.moveFavourite(menuItem.id, dir)} onUnpin={() => { s.toggleFavourite(menuItem.id); setMenuFor(null); }} />
      )}
    </div>
  );
}

interface MenuProps { item: CatalogItem; index: number; count: number; onClose(): void; onMove(dir: -1 | 1): void; onUnpin(): void }

/** Anchored above the item's slot (fixed, so the scrolling strip does not clip it); follows the slot when it moves. */
function PinMenu({ item, index, count, onClose, onMove, onUnpin }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  // Runs after the menu is in the DOM (rendered hidden at first), so its real width is known for centring.
  useLayoutEffect(() => {
    const slot = document.querySelector(`[data-pin="${CSS.escape(item.id)}"]`);
    const menu = ref.current;
    if (!slot || !menu) return;
    slot.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    const r = slot.getBoundingClientRect();
    const w = menu.getBoundingClientRect().width;
    setPos({ left: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)), bottom: window.innerHeight - r.top + 6 });
  }, [item.id, index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="pop-catcher" onPointerDown={onClose} />
      <div ref={ref} className="pin-menu" role="menu" aria-label={T.itemMenu(item.name)}
        style={pos ? { left: pos.left, bottom: pos.bottom } : { left: 0, bottom: 0, visibility: 'hidden' }}>
        <button type="button" role="menuitem" className="btn" disabled={index <= 0} onClick={() => onMove(-1)}>{T.moveLeft}</button>
        <button type="button" role="menuitem" className="btn" onClick={onUnpin}>{T.unpin}</button>
        <button type="button" role="menuitem" className="btn" disabled={index >= count - 1} onClick={() => onMove(1)}>{T.moveRight}</button>
      </div>
    </>
  );
}
