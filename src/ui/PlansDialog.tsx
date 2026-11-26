/** "Мої плани": stored plans with open / rename / duplicate / delete / export, plus new plan, import and share link. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FarmTypeId } from '../stardew/data/types';
import { ConfirmDialog } from './Dialog';
import { LONG_LINK, type PlanManager, type PlanSummary } from './plans';
import { useStore } from './store';
import { FARM_NAMES, FARMS, T } from './text';

const rtf = new Intl.RelativeTimeFormat('uk', { numeric: 'auto' });

/** "щойно", "5 хв тому", "вчора" … or a date for older plans. */
export function relativeTime(then: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return T.justNow;
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute');
  if (s < 86_400) return rtf.format(-Math.floor(s / 3600), 'hour');
  if (s < 7 * 86_400) return rtf.format(-Math.floor(s / 86_400), 'day');
  return new Date(then).toLocaleDateString('uk-UA');
}

/** Farm label of a stored plan; unknown → empty. */
function farmLabel(farm: string | undefined): string {
  return farm && farm in FARM_NAMES ? FARM_NAMES[farm as FarmTypeId] : '';
}

interface Row extends PlanSummary { thumbUrl?: string }

export function PlansDialog({ manager, onClose }: { manager: PlanManager; onClose(): void }) {
  const currentId = useStore((s) => s.planId);
  const currentName = useStore((s) => s.committed.name);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [newFarm, setNewFarm] = useState<FarmTypeId>('standard');
  const [link, setLink] = useState<{ text: string; copied: boolean } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  const reload = useCallback(async () => {
    const list = await manager.list();
    for (const u of urls.current) URL.revokeObjectURL(u);
    urls.current = [];
    setRows(list.map((p) => {
      const thumbUrl = p.thumbnail ? URL.createObjectURL(p.thumbnail) : undefined;
      if (thumbUrl) urls.current.push(thumbUrl);
      return { ...p, thumbUrl };
    }));
  }, [manager]);

  useEffect(() => {
    void reload();
    return () => { for (const u of urls.current) URL.revokeObjectURL(u); urls.current = []; };
  }, [reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !deleting && !renaming) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, deleting, renaming]);

  const act = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { setMessage(null); await fn(); } catch (e) { console.error(e); setMessage(T.actionFailed); } finally { setBusy(false); }
    await reload();
  };

  const openPlan = (id: string) => act(async () => { if (await manager.open(id)) onClose(); });
  const onFile = (file: File | undefined) => {
    if (!file) return;
    void act(async () => {
      const text = await file.text().catch(() => '');
      if (await manager.importText(text)) onClose();
    });
  };
  const share = (id: string) => act(async () => {
    const url = await manager.shareLink(id);
    if (!url) { setMessage(T.linkFailed); return; }
    setMessage(url.length > LONG_LINK ? T.linkLong : null);
    let copied = false;
    try { if (navigator.clipboard) { await navigator.clipboard.writeText(url); copied = true; } } catch { /* fall back to the text field */ }
    setLink({ text: url, copied });
  });
  useEffect(() => { if (link && !link.copied) { linkField.current?.focus(); linkField.current?.select(); } }, [link]);

  const submitRename = () => {
    if (!renaming) return;
    const { id, name } = renaming;
    setRenaming(null);
    void act(() => manager.rename(id, name));
  };

  const list = rows ?? [];
  return (
    <>
    <div className="backdrop" onClick={onClose}>
      <div className="sheet plans-sheet" role="dialog" aria-modal="true" aria-label={T.myPlans} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 className="sheet-title">{T.myPlans}</h2>
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>{T.close}</button>
        </div>
        <div className="plans-tools">
          <select className="select" aria-label={T.newPlanFarm} value={newFarm} onChange={(e) => setNewFarm(e.target.value as FarmTypeId)}>
            {FARMS.map((f) => <option key={f} value={f}>{FARM_NAMES[f]}</option>)}
          </select>
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void act(async () => { await manager.create(newFarm); onClose(); })}>{T.newPlan}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>{T.importFile}</button>
          <input ref={fileInput} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1}
            data-testid="import-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; onFile(f); }} />
        </div>
        {message && <p className="plans-note" role="status">{message}</p>}
        {link && (
          <div className="plans-link">
            <p role="status">{link.copied ? T.linkCopied : T.linkManual}</p>
            <input ref={linkField} className="search" readOnly value={link.text} aria-label={T.shareLink}
              onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}
        <ul className="plans-list">
          {rows && list.length === 0 && <li className="empty">{T.plansEmpty}</li>}
          {list.map((p) => {
            const isCurrent = p.id === currentId;
            const name = isCurrent ? currentName : p.name;
            const farm = farmLabel(p.farm);
            return (
              <li key={p.id} className={`plan-row${isCurrent ? ' is-current' : ''}`}>
                <button type="button" className="plan-main" disabled={busy || isCurrent} aria-label={`${T.open}: ${name}`}
                  aria-current={isCurrent || undefined} onClick={() => void openPlan(p.id)}>
                  {p.thumbUrl ? <img className="plan-thumb" src={p.thumbUrl} alt="" /> : <span className="plan-thumb" />}
                  <span className="plan-text">
                    <span className="plan-name">{name}</span>
                    <span className="plan-meta">{[isCurrent ? T.current : '', farm, relativeTime(p.updatedAt)].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
                {renaming?.id === p.id ? (
                  <form className="plan-rename" onSubmit={(e) => { e.preventDefault(); submitRename(); }}>
                    <input className="search" autoFocus value={renaming.name} maxLength={80} aria-label={T.planName}
                      onChange={(e) => setRenaming({ id: p.id, name: e.target.value })} />
                    <button type="submit" className="btn btn-primary">{T.save}</button>
                    <button type="button" className="btn" onClick={() => setRenaming(null)}>{T.cancel}</button>
                  </form>
                ) : (
                  <div className="plan-actions">
                    <button type="button" className="btn" disabled={busy} onClick={() => setRenaming({ id: p.id, name })}>{T.rename}</button>
                    <button type="button" className="btn" disabled={busy} onClick={() => void act(() => manager.duplicate(p.id))}>{T.duplicate}</button>
                    <button type="button" className="btn" disabled={busy} onClick={() => void act(() => manager.exportFile(p.id))}>{T.exportFile}</button>
                    <button type="button" className="btn" disabled={busy} onClick={() => void share(p.id)}>{T.shareLink}</button>
                    <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setDeleting(p)}>{T.delete}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
      {deleting && (
        <ConfirmDialog title={T.deletePlan(deleting.id === currentId ? currentName : deleting.name)} message={T.deleteHint}
          confirmLabel={T.delete} onCancel={() => setDeleting(null)}
          onConfirm={() => { const id = deleting.id; setDeleting(null); void act(() => manager.remove(id)); }} />
      )}
    </>
  );
}
