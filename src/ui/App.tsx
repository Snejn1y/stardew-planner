/** App shell: loads the game data, owns the store, lays out top bar, map and toolbar, and the farm-switch prompt. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCatalog, loadFarm } from '../stardew/data/load';
import type { Catalog, FarmTypeId } from '../stardew/data/types';
import { newPlan } from '../stardew/plan/model';
import { CatalogPanel } from './CatalogPanel';
import { ConfirmDialog } from './Dialog';
import { MapView, type MapApi } from './MapView';
import { browserStorage, createStore, randomUid, StoreContext, type PlannerStore } from './store';
import { FARM_NAMES, FARMS, SEASONS, T } from './text';
import { Toolbar } from './Toolbar';
import { TopBar } from './TopBar';
import './app.css';

function initialFromUrl() {
  const q = new URLSearchParams(location.search);
  return {
    farm: FARMS.find((f) => f === q.get('farm')) ?? 'standard',
    season: SEASONS.find((s) => s === q.get('season')) ?? 'spring',
  };
}

export function App() {
  const [data, setData] = useState<{ store: PlannerStore; catalog: Catalog } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    const { farm, season } = initialFromUrl();
    Promise.all([loadFarm(farm), loadCatalog()]).then(([map, catalog]) => {
      if (!live) return;
      const plan = { ...newPlan(farm, map, catalog, randomUid), season };
      setData({ store: createStore({ map, catalog, plan, storage: browserStorage() }), catalog });
    }, (e: unknown) => { console.error(e); if (live) setError(true); });
    return () => { live = false; };
  }, []);

  if (error) return <div className="splash">{T.loadFailed}</div>;
  if (!data) return <div className="splash">{T.loading}</div>;
  return (
    <StoreContext.Provider value={data.store}>
      <Shell store={data.store} catalog={data.catalog} />
    </StoreContext.Provider>
  );
}

function Shell({ store, catalog }: { store: PlannerStore; catalog: Catalog }) {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [pendingFarm, setPendingFarm] = useState<FarmTypeId | null>(null);
  const mapApi = useRef<MapApi>(null);
  const closeCatalog = useCallback(() => setCatalogOpen(false), []);
  const cancelFarm = useCallback(() => setPendingFarm(null), []);

  const confirmFarm = () => {
    const farm = pendingFarm;
    setPendingFarm(null);
    if (!farm) return;
    loadFarm(farm).then((map) => store.newPlan(farm, map), (e: unknown) => console.error(e));
  };

  return (
    <div className="app">
      <TopBar
        onRequestFarm={setPendingFarm}
        onPickWarning={(uid) => { store.setMode('select'); store.setSelection(uid); mapApi.current?.centreOn(uid); }}
      />
      <MapView store={store} catalog={catalog} apiRef={mapApi} />
      <Toolbar onOpenCatalog={() => setCatalogOpen(true)} />
      {catalogOpen && <CatalogPanel onClose={closeCatalog} />}
      {pendingFarm && (
        <ConfirmDialog title={T.newPlanFor(FARM_NAMES[pendingFarm])} message={T.newPlanHint} confirmLabel={T.newPlan}
          onConfirm={confirmFarm} onCancel={cancelFarm} />
      )}
    </div>
  );
}
