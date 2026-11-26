/** Full catalog: category tabs, search, item grid with a pin star on each item (a long press pins too). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon, StarIcon } from './icons';
import { ItemButton } from './ItemButton';
import { useStore } from './store';
import { categoryName, T } from './text';
import { useWheelScrollX } from './useWheelScrollX';

const FAV = '\u0000fav';
const ALL = '\u0000all';

export function CatalogPanel({ onClose }: { onClose(): void }) {
  const s = useStore();
  const all = s.catalog.items;
  // Farmhouse / Greenhouse can only be moved, never built: not offered.
  const items = useMemo(() => all.filter((i) => s.store.pickable(i.id)), [all, s.store]);
  const categories = useMemo(() => [...new Set(items.map((i) => i.category))], [items]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState(() => s.store.item(s.selectedItem)?.category ?? categories[0] ?? ALL);

  const tabs = useRef<HTMLDivElement>(null);
  useWheelScrollX(tabs);
  useEffect(() => {
    tabs.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const shown = q
    ? items.filter((i) => i.name.toLowerCase().includes(q))
    : tab === FAV ? s.favourites.filter((id) => s.store.pickable(id)).map((id) => s.store.item(id)).filter((i) => !!i)
      : tab === ALL ? items : items.filter((i) => i.category === tab);

  const tabBtn = (id: string, label: string) => (
    <button key={id} type="button" role="tab" aria-selected={!q && tab === id} className={`tab${!q && tab === id ? ' is-active' : ''}`}
      onClick={() => { setTab(id); setQuery(''); }}>{label}</button>
  );

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={T.catalog} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <input type="search" className="search" aria-label={T.search} placeholder={T.searchPlaceholder}
            value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} />
          <button type="button" className="icon-btn" aria-label={T.close} title={T.close} onClick={onClose}><CloseIcon /></button>
        </div>
        <div className="tabs" role="tablist" ref={tabs}>
          {s.favourites.length > 0 && tabBtn(FAV, T.favourites)}
          {tabBtn(ALL, T.all)}
          {categories.map((c) => tabBtn(c, categoryName(c)))}
        </div>
        <div className="catalog-grid">
          {shown.length === 0 && <p className="empty">{T.nothingFound}</p>}
          {shown.map((i) => {
            const fav = s.favourites.includes(i.id);
            return (
              <div key={i.id} className="catalog-cell">
                <ItemButton item={i} selected={i.id === s.selectedItem}
                  onSelect={(id) => { s.selectItem(id); onClose(); }} onLongPress={s.toggleFavourite} />
                <button type="button" className={`star-btn${fav ? ' is-on' : ''}`} aria-pressed={fav}
                  aria-label={T.pinItem(i.name)} title={T.pinItem(i.name)} onClick={() => s.toggleFavourite(i.id)}>
                  <StarIcon filled={fav} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
