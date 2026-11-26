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
    const renders = { toolbar: 0, topbar: 0 };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(
      <StoreContext.Provider value={store}>
        <Profiler id="toolbar" onRender={() => { renders.toolbar++; }}><Toolbar onOpenCatalog={() => {}} /></Profiler>
        <Profiler id="topbar" onRender={() => { renders.topbar++; }}><TopBar onRequestFarm={() => {}} onOpenPlans={() => {}} onPickWarning={() => {}} /></Profiler>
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
