/** Top bar: farm and season, undo/redo, plans menu, zones menu (which zone kinds to show), item counter, warnings. */
import { useMemo, useState, type ReactNode } from 'react';
import type { FarmTypeId, Season } from '../stardew/data/types';
import { AoeIcon, ListIcon, MenuIcon, RedoIcon, ShareIcon, UndoIcon, WarnIcon } from './icons';
import { SharePanel } from './SharePanel';
import { usePlanner, useStore, type AppState } from './store';
import { FARM_NAMES, FARMS, SEASON_NAMES, SEASONS, T, ZONE_NAMES } from './text';
import { AOE_COLORS, AOE_KINDS } from '../stardew/render/aoeStyle';
import { hex } from './AoeLegend';
import { WarningsList } from './WarningsList';

type Pop = 'plans' | 'count' | 'warnings' | 'zones' | 'share' | null;

interface Props {
  onRequestFarm(farm: FarmTypeId): void;
  onOpenPlans(): void;
  onPickWarning(uid: string): void;
  shareLink(): string;
  exportPng(grid: boolean): Promise<Blob | undefined>;
}

/** Only committed state: stroke batches never re-render the top bar. */
export const topBarSlice = (st: AppState) => ({
  committed: st.committed, warnings: st.warnings, canUndo: st.canUndo, canRedo: st.canRedo, aoeKinds: st.aoeKinds,
});

export function TopBar({ onRequestFarm, onOpenPlans, onPickWarning, shareLink, exportPng }: Props) {
  const store = usePlanner();
  const { committed, warnings, canUndo, canRedo, aoeKinds } = useStore(topBarSlice);
  const [pop, setPop] = useState<Pop>(null);
  const toggle = (p: Pop) => setPop((cur) => (cur === p ? null : p));

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of committed.placements) {
      const id = store.item(p.itemId)?.rotationOf ?? p.itemId; // rotations count as their item
      m.set(id, (m.get(id) ?? 0) + 1);
    }
    return [...m].map(([id, n]) => ({ id, n, name: store.item(id)?.name ?? id }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [committed, store]);

  const popBtn = (p: Exclude<Pop, null>, label: string, icon: ReactNode, badge?: number, extra = '') => (
    <button type="button" className={`icon-btn${pop === p ? ' is-active' : ''}${extra}`} aria-label={label} title={label}
      aria-expanded={pop === p} onClick={() => toggle(p)}>
      {icon}{badge !== undefined && badge > 0 && <span className="badge">{badge}</span>}
    </button>
  );

  return (
    <header className="topbar">
      <h1 className="app-title">Stardew Farm Planner</h1>
      <select className="select" aria-label={T.farm} value={committed.farm}
        onChange={(e) => onRequestFarm(e.target.value as FarmTypeId)}>
        {FARMS.map((f) => <option key={f} value={f}>{FARM_NAMES[f]}</option>)}
      </select>
      <select className="select" aria-label={T.season} value={committed.season}
        onChange={(e) => store.setSeason(e.target.value as Season)}>
        {SEASONS.map((x) => <option key={x} value={x}>{SEASON_NAMES[x]}</option>)}
      </select>
      <div className="spacer" />
      <button type="button" className="icon-btn" aria-label={T.undo} title={T.undo} disabled={!canUndo} onClick={store.undo}><UndoIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.redo} title={T.redo} disabled={!canRedo} onClick={store.redo}><RedoIcon /></button>
      {popBtn('zones', T.allAoe, <AoeIcon />, undefined, aoeKinds.length ? ' is-on' : '')}
      {popBtn('count', T.counter, <ListIcon />)}
      {popBtn('warnings', T.warnings, <WarnIcon />, warnings.length, warnings.length ? ' has-warnings' : '')}
      {popBtn('share', T.share, <ShareIcon />)}
      {popBtn('plans', T.plans, <MenuIcon />)}

      {pop && <div className="pop-catcher" onClick={() => setPop(null)} />}
      {pop === 'count' && (
        <div className="popover" role="region" aria-label={T.counter}>
          {counts.length === 0 ? <p className="empty">{T.counterEmpty}</p> : (
            <ul className="list">{counts.map((c) => <li key={c.id} className="count-row">{`${c.n} × ${c.name}`}</li>)}</ul>
          )}
        </div>
      )}
      {pop === 'zones' && (
        <div className="popover zones-pop" role="group" aria-label={T.allAoe}>
          {AOE_KINDS.map((k) => (
            <label key={k} className="zone-row">
              <input type="checkbox" checked={aoeKinds.includes(k)} onChange={() => store.toggleAoeKind(k)} />
              <i className={`sw${k === 'water' ? ' is-fill' : ''}`} style={k === 'water' ? { background: hex(AOE_COLORS[k]) } : { borderColor: hex(AOE_COLORS[k]) }} />
              {ZONE_NAMES[k]}
            </label>
          ))}
          <div className="zone-actions">
            <button type="button" className="btn" onClick={() => store.setShowAllAoe(true)}>{T.zonesAll}</button>
            <button type="button" className="btn" onClick={() => store.setShowAllAoe(false)}>{T.zonesNone}</button>
          </div>
        </div>
      )}
      {pop === 'share' && <SharePanel link={shareLink} png={exportPng} />}
      {pop === 'warnings' && (
        <div className="popover" role="region" aria-label={T.warnings}>
          <WarningsList onPick={(uid) => { setPop(null); onPickWarning(uid); }} />
        </div>
      )}
      {pop === 'plans' && (
        <div className="popover" role="menu" aria-label={T.plans}>
          <button type="button" role="menuitem" className="list-btn" onClick={() => { setPop(null); onOpenPlans(); }}>
            {T.myPlans}
          </button>
          <button type="button" role="menuitem" className="list-btn" onClick={() => { setPop(null); onRequestFarm(committed.farm); }}>
            {T.newPlan}
          </button>
        </div>
      )}
    </header>
  );
}
