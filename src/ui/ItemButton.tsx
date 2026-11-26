/** A big item button: tap selects, long-press (pen, finger or mouse) toggles the favourite. */
import { useRef } from 'react';
import type { CatalogItem } from '../stardew/data/types';
import { StarIcon } from './icons';
import { ItemIcon } from './ItemIcon';

export const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 10;

interface Props {
  item: CatalogItem;
  selected: boolean;
  favourite: boolean;
  onSelect(id: string): void;
  onToggleFavourite(id: string): void;
  className?: string;
}

export function ItemButton({ item, selected, favourite, onSelect, onToggleFavourite, className }: Props) {
  const press = useRef<{ timer: number; x: number; y: number; id: number } | null>(null);
  const fired = useRef(false);
  const stop = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  return (
    <button
      type="button"
      className={`item-btn${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      aria-pressed={selected}
      aria-label={item.name}
      title={item.name}
      onPointerDown={(e) => {
        stop();
        fired.current = false;
        const id = e.pointerId;
        press.current = {
          x: e.clientX, y: e.clientY, id,
          timer: window.setTimeout(() => { fired.current = true; press.current = null; onToggleFavourite(item.id); }, LONG_PRESS_MS),
        };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (p && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_CANCEL_PX) stop();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (fired.current) { fired.current = false; return; }
        onSelect(item.id);
      }}
    >
      <ItemIcon item={item} />
      <span className="item-name">{item.name}</span>
      {favourite && <span className="item-fav"><StarIcon filled /></span>}
    </button>
  );
}
