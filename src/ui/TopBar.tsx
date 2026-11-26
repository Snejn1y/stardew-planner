/** Top bar: farm and season, undo/redo, plans menu, show-all-AOE, item counter, warnings. */
import { useMemo, useState, type ReactNode } from 'react';
import type { FarmTypeId, Season } from '../stardew/data/types';
import { AoeIcon, ListIcon, MenuIcon, RedoIcon, UndoIcon, WarnIcon } from './icons';
import { useStore } from './store';
import { FARM_NAMES, FARMS, SEASON_NAMES, SEASONS, T } from './text';
import { WarningsList } from './WarningsList';

type Pop = 'plans' | 'count' | 'warnings' | null;

interface Props {
  onRequestFarm(farm: FarmTypeId): void;
  onPickWarning(uid: string): void;
}

export function TopBar({ onRequestFarm, onPickWarning }: Props) {
  const s = useStore();
  const [pop, setPop] = useState<Pop>(null);
  const toggle = (p: Pop) => setPop((cur) => (cur === p ? null : p));

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of s.plan.placements) m.set(p.itemId, (m.get(p.itemId) ?? 0) + 1);
    return [...m].map(([id, n]) => ({ id, n, name: s.store.item(id)?.name ?? id }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [s.plan, s.store]);

  const popBtn = (p: Exclude<Pop, null>, label: string, icon: ReactNode, badge?: number, extra = '') => (
    <button type="button" className={`icon-btn${pop === p ? ' is-active' : ''}${extra}`} aria-label={label} title={label}
      aria-expanded={pop === p} onClick={() => toggle(p)}>
      {icon}{badge !== undefined && badge > 0 && <span className="badge">{badge}</span>}
    </button>
  );

  return (
    <header className="topbar">
      <h1 className="app-title">Stardew Farm Planner</h1>
      <select className="select" aria-label={T.farm} value={s.plan.farm}
        onChange={(e) => onRequestFarm(e.target.value as FarmTypeId)}>
        {FARMS.map((f) => <option key={f} value={f}>{FARM_NAMES[f]}</option>)}
      </select>
      <select className="select" aria-label={T.season} value={s.plan.season}
        onChange={(e) => s.setSeason(e.target.value as Season)}>
        {SEASONS.map((x) => <option key={x} value={x}>{SEASON_NAMES[x]}</option>)}
      </select>
      <div className="spacer" />
      <button type="button" className="icon-btn" aria-label={T.undo} title={T.undo} disabled={!s.canUndo} onClick={s.undo}><UndoIcon /></button>
      <button type="button" className="icon-btn" aria-label={T.redo} title={T.redo} disabled={!s.canRedo} onClick={s.redo}><RedoIcon /></button>
      <button type="button" className={`icon-btn${s.showAllAoe ? ' is-active' : ''}`} aria-label={T.allAoe} title={T.allAoe}
        aria-pressed={s.showAllAoe} onClick={() => s.setShowAllAoe(!s.showAllAoe)}><AoeIcon /></button>
      {popBtn('count', T.counter, <ListIcon />)}
      {popBtn('warnings', T.warnings, <WarnIcon />, s.warnings.length, s.warnings.length ? ' has-warnings' : '')}
      {popBtn('plans', T.plans, <MenuIcon />)}

      {pop && <div className="pop-catcher" onClick={() => setPop(null)} />}
      {pop === 'count' && (
        <div className="popover" role="region" aria-label={T.counter}>
          {counts.length === 0 ? <p className="empty">{T.counterEmpty}</p> : (
            <ul className="list">{counts.map((c) => <li key={c.id} className="count-row">{`${c.n} × ${c.name}`}</li>)}</ul>
          )}
        </div>
      )}
      {pop === 'warnings' && (
        <div className="popover" role="region" aria-label={T.warnings}>
          <WarningsList onPick={(uid) => { setPop(null); onPickWarning(uid); }} />
        </div>
      )}
      {pop === 'plans' && (
        <div className="popover" role="menu" aria-label={T.plans}>
          <button type="button" role="menuitem" className="list-btn" onClick={() => { setPop(null); onRequestFarm(s.plan.farm); }}>
            {T.newPlan}
          </button>
        </div>
      )}
    </header>
  );
}
