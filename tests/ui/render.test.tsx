// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { act, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { catalog, findOpenArea, loadFarm } from '../stardew/rules/helpers';
import { createStore, StoreContext } from '../../src/ui/store';
import { Toolbar } from '../../src/ui/Toolbar';
import { TopBar } from '../../src/ui/TopBar';

// Icons draw sprites into canvases (no canvas in jsdom); they are not what this test is about.
vi.mock('../../src/ui/ItemIcon', () => ({ ItemIcon: () => null }));

beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });

const map = loadFarm('standard');
const area = findOpenArea(map, 6);

describe('re-render granularity', () => {
  it('stroke batches re-render neither the toolbar nor the top bar; the commit re-renders only the top bar', () => {
    let seq = 0;
    const store = createStore({ map, catalog, uid: () => `r${seq++}` });
    store.selectItem('(O)645');
    const renders = { toolbar: 0, topbar: 0 };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(
      <StoreContext.Provider value={store}>
        <Profiler id="toolbar" onRender={() => { renders.toolbar++; }}><Toolbar onOpenCatalog={() => {}} /></Profiler>
        <Profiler id="topbar" onRender={() => { renders.topbar++; }}><TopBar onRequestFarm={() => {}} onOpenPlans={() => {}} onPickWarning={() => {}} shareLink={() => ''} exportPng={async () => undefined} /></Profiler>
      </StoreContext.Provider>,
    ));
    const start = { ...renders };

    act(() => store.beginStroke());
    for (let i = 0; i < 5; i++) act(() => store.applyStroke([{ tx: area.x + i, ty: area.y }]));
    expect(store.getState().plan.placements.length).toBe(map.defaultBuildings.length + 5);
    expect(renders).toEqual(start);

    act(() => store.endStroke());
    expect(renders.toolbar).toBe(start.toolbar);
    expect(renders.topbar).toBe(start.topbar + 1);

    act(() => store.setMode('erase'));
    expect(renders.toolbar).toBe(start.toolbar + 1);
    act(() => root.unmount());
  });
});

describe('toolbar delete button', () => {
  it('is hidden for a selected Farmhouse (movable only) and shown for a deletable item', () => {
    let seq = 0;
    const store = createStore({ map, catalog, uid: () => `d${seq++}` });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<StoreContext.Provider value={store}><Toolbar onOpenCatalog={() => {}} /></StoreContext.Provider>));
    const hasDelete = () => [...el.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Видалити');

    const farmhouse = store.getState().plan.placements.find((p) => p.itemId === '(BLD)Farmhouse')!;
    act(() => { store.setMode('select'); store.setSelection(farmhouse.uid); });
    expect(hasDelete()).toBe(false);

    act(() => { store.selectItem('hoedirt'); store.setMode('rect'); store.beginStroke(); store.applyStroke([{ tx: area.x, ty: area.y }]); store.endStroke(); store.setMode('select'); });
    const tile = store.getState().plan.placements.find((p) => p.itemId === 'hoedirt')!;
    act(() => store.setSelection(tile.uid));
    expect(hasDelete()).toBe(true);
    act(() => root.unmount());
  });
});

describe('item strip (pinned items only)', () => {
  const SPR = '(O)645', PATH = '(FL)6', WELL = '(BLD)Well';
  function mount() {
    let seq = 0;
    const store = createStore({ map, catalog, uid: () => `s${seq++}` });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<StoreContext.Provider value={store}><Toolbar onOpenCatalog={() => {}} /></StoreContext.Provider>));
    const strip = () => el.querySelector('.item-strip')!;
    const names = () => [...strip().querySelectorAll('.item-btn')].map((b) => b.getAttribute('aria-label'));
    const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent === label)!;
    return { store, el, strip, names, button, unmount: () => act(() => root.unmount()) };
  }
  const name = (id: string) => catalog.items.find((i) => i.id === id)!.name;

  it('starts empty with a hint; the selected unpinned item shows as a temporary slot that can be pinned', () => {
    const { store, strip, names, button, unmount } = mount();
    expect(names()).toEqual([]);
    expect(strip().textContent).toBe('Закріпіть предмети з каталогу ★');
    act(() => store.selectItem(SPR));
    expect(names()).toEqual([name(SPR)]);
    expect(strip().querySelector('.item-btn')!.classList.contains('is-temp')).toBe(true);
    act(() => store.selectItem(PATH));
    expect(names()).toEqual([name(PATH)]); // the temporary slot follows the selection
    act(() => button(`${name(PATH)}: закріпити`).click());
    expect(store.getState().favourites).toEqual([PATH]);
    expect(strip().querySelector('.is-temp')).toBeNull();
    expect(names()).toEqual([name(PATH)]);
    act(() => store.selectItem(SPR));
    expect(names()).toEqual([name(SPR), name(PATH)]); // temporary first, then the pins
    unmount();
  });

  it('a long press on a pinned item opens the menu without selecting; unpin and move work', () => {
    vi.useFakeTimers();
    try {
      const { store, names, button, unmount } = mount();
      act(() => { store.toggleFavourite(PATH); store.toggleFavourite(WELL); store.selectItem(PATH); });
      expect(names()).toEqual([name(PATH), name(WELL)]);
      const well = button(name(WELL));
      act(() => { well.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 3, button: 0 })); });
      act(() => { vi.advanceTimersByTime(600); });
      act(() => { well.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 3 })); well.click(); });
      expect(store.getState().selectedItem).toBe(PATH); // the press did not select
      expect(document.querySelector('[role="menu"]')!.getAttribute('aria-label')).toBe(`${name(WELL)}: дії`);
      act(() => button('Ліворуч').click());
      expect(store.getState().favourites).toEqual([WELL, PATH]);
      expect(button('Ліворуч').disabled).toBe(true);
      act(() => button('Відкріпити').click());
      expect(store.getState().favourites).toEqual([PATH]);
      expect(document.querySelector('[role="menu"]')).toBeNull();
      expect(store.getState().selectedItem).toBe(PATH);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('rectangle variant toggle', () => {
  it('shows only while the rectangle is on, with the item default pressed; a press switches and is remembered', () => {
    const store = createStore({ map, catalog });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<StoreContext.Provider value={store}><Toolbar onOpenCatalog={() => {}} /></StoreContext.Provider>));
    const btn = (label: string) => [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
    expect(btn('Прямокутник: рамка або заливка')).toBeDefined();
    act(() => store.selectItem('fence:322'));
    expect(btn('Рамка')).toBeUndefined();
    act(() => btn('Прямокутник: рамка або заливка')!.click());
    expect(btn('Рамка')!.getAttribute('aria-pressed')).toBe('true');
    expect(btn('Заливка')!.getAttribute('aria-pressed')).toBe('false');
    act(() => btn('Заливка')!.click());
    expect(store.getState().rectVariant).toBe('fill');
    act(() => store.selectItem('(FL)6'));
    expect(btn('Заливка')!.getAttribute('aria-pressed')).toBe('true');
    act(() => store.selectItem('fence:322'));
    expect(btn('Заливка')!.getAttribute('aria-pressed')).toBe('true');
    act(() => root.unmount());
  });
});
