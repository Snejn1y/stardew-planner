/** A big item button: tap selects; a long press (pen, finger or mouse) calls onLongPress instead of selecting. */
import { useRef } from 'react';
import type { CatalogItem } from '../stardew/data/types';
import { ItemIcon } from './ItemIcon';
import { T } from './text';

export const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 10;

interface Props {
  item: CatalogItem;
  selected: boolean;
  onSelect(id: string): void;
  /** Without it a long press is just a slow tap. */
  onLongPress?(id: string, el: HTMLElement): void;
  className?: string;
  label?: string;
}

export function ItemButton({ item, selected, onSelect, onLongPress, className, label }: Props) {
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
      aria-label={label ?? item.name}
      title={label ?? item.name}
      onPointerDown={(e) => {
        stop();
        fired.current = false;
        if (!onLongPress || e.button !== 0) return;
        const el = e.currentTarget;
        press.current = {
          x: e.clientX, y: e.clientY, id: e.pointerId,
          timer: window.setTimeout(() => { fired.current = true; press.current = null; onLongPress(item.id, el); }, LONG_PRESS_MS),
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
      {(item.rotations?.length ?? 0) > 1 && <span className="rot-badge" title={T.rotatable} aria-hidden="true">⟳</span>}
      <span className="item-name">{item.name}</span>
    </button>
  );
}
