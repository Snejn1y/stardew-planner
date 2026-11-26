/** App shell: loads the game data, owns the store, lays out top bar, map and toolbar, and the farm-switch prompt. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCatalog, loadFarm } from '../stardew/data/load';
import type { Catalog, FarmTypeId } from '../stardew/data/types';
import { CatalogPanel } from './CatalogPanel';
import { ConfirmDialog, UnsavedDialog } from './Dialog';
import { MapView, type MapApi } from './MapView';
import { clearHash, PlanManager, resolveInitial, type Initial, type Notice, type UnsavedChoice } from './plans';
import { PlansDialog } from './PlansDialog';
import { browserStorage, createStore, StoreContext, useStore, type PlannerStore } from './store';
import { FARM_NAMES, FARMS, SEASONS, T } from './text';
import { Toolbar } from './Toolbar';
import { TopBar } from './TopBar';
import { UpdateBanner } from './UpdateBanner';
import { applyServiceWorkerUpdate, onUpdateAvailable } from '../pwa/register';
import './app.css';

function initialFromUrl() {
  const q = new URLSearchParams(location.search);
  return {
    farm: FARMS.find((f) => f === q.get('farm')) ?? 'standard',
    season: SEASONS.find((s) => s === q.get('season')) ?? 'spring',
  };
}

export function App() {
  const [data, setData] = useState<{ store: PlannerStore; catalog: Catalog; initial: Initial } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    const storage = browserStorage();
    (async () => {
      const catalog = await loadCatalog();
      const initial = await resolveInitial({ catalog, loadMap: loadFarm, storage, fallback: initialFromUrl(), hash: location.hash });
      if (location.hash.startsWith('#p=')) clearHash();
      if (!live) return;
      setData({ store: createStore({ map: initial.map, catalog, plan: initial.plan, planId: initial.id, storage }), catalog, initial });
    })().catch((e: unknown) => { console.error(e); if (live) setError(true); });
    return () => { live = false; };
  }, []);

  if (error) return <div className="splash">{T.loadFailed}</div>;
  if (!data) return <div className="splash">{T.loading}</div>;
  return (
    <StoreContext.Provider value={data.store}>
      <Shell store={data.store} catalog={data.catalog} initial={data.initial} />
    </StoreContext.Provider>
  );
}

function Shell({ store, catalog, initial }: { store: PlannerStore; catalog: Catalog; initial: Initial }) {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [pendingFarm, setPendingFarm] = useState<FarmTypeId | null>(null);
  const [notice, setNotice] = useState<Notice | null>(initial.notice ?? null);
  const [unsaved, setUnsaved] = useState<((c: UnsavedChoice) => void) | null>(null);
  const stroking = useStore((s) => s.stroking);
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => onUpdateAvailable(() => setUpdateReady(true)), []);
  const mapApi = useRef<MapApi>(null);
  const closeCatalog = useCallback(() => setCatalogOpen(false), []);
  const closePlans = useCallback(() => setPlansOpen(false), []);
  const cancelFarm = useCallback(() => setPendingFarm(null), []);

  const manager = useMemo(() => new PlanManager({
    store, catalog, loadMap: loadFarm, notify: setNotice,
    confirmUnsaved: () => new Promise<UnsavedChoice>((resolve) => setUnsaved(() => resolve)), storage: browserStorage(),
    thumbnail: async (w) => mapApi.current?.thumbnail(w),
  }), [store, catalog]);
  useEffect(() => {
    manager.start({ remember: !initial.storageFailed });
    if (initial.fresh && !initial.storageFailed) void manager.saveCurrent();
    const onHash = () => {
      if (!location.hash.startsWith('#p=')) return;
      const hash = location.hash;
      clearHash();
      void manager.importHash(hash);
    };
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener('hashchange', onHash); manager.dispose(); };
  }, [manager, initial]);

  // Reloading for an app update must not lose the last edit: save it now; a failed save asks first.
  const applyUpdate = useCallback(() => {
    void manager.confirmLeave().then((ok) => { if (ok) applyServiceWorkerUpdate(); }).catch((e: unknown) => console.error(e));
  }, [manager]);

  const confirmFarm = () => {
    const farm = pendingFarm;
    setPendingFarm(null);
    if (farm) void manager.create(farm).catch((e: unknown) => console.error(e));
  };

  return (
    <div className="app">
      <TopBar
        onRequestFarm={setPendingFarm}
        onOpenPlans={() => setPlansOpen(true)}
        onPickWarning={(uid) => { store.setSelection(uid); mapApi.current?.centreOn(uid); }}
        shareLink={() => manager.currentLink()}
        exportPng={async (grid) => mapApi.current?.exportPng(grid)}
      />
      <MapView store={store} catalog={catalog} apiRef={mapApi} />
      <Toolbar onOpenCatalog={() => setCatalogOpen(true)} />
      {catalogOpen && <CatalogPanel onClose={closeCatalog} />}
      {plansOpen && <PlansDialog manager={manager} onClose={closePlans} />}
      {pendingFarm && (
        <ConfirmDialog title={T.newPlanFor(FARM_NAMES[pendingFarm])} message={T.newPlanHint} confirmLabel={T.newPlan}
          onConfirm={confirmFarm} onCancel={cancelFarm} />
      )}
      {unsaved && <UnsavedDialog onChoose={(c) => { unsaved(c); setUnsaved(null); }} />}
      {(updateReady || notice) && (
        <div className="notices">
          {notice && (
            <div className={`notice${notice.kind === 'error' ? ' is-error' : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
              <p>{notice.text}</p>
              {notice.action && <button type="button" className="btn btn-primary" onClick={notice.action.run}>{notice.action.label}</button>}
              <button type="button" className="btn" onClick={() => setNotice(null)}>{T.dismiss}</button>
            </div>
          )}
          {updateReady && <UpdateBanner stroking={stroking} onUpdate={applyUpdate} />}
        </div>
      )}
    </div>
  );
}
