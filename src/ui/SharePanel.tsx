/** "Поділитися": copy a link to the current plan, or save the whole farm as a PNG (with or without the grid). */
import { useState } from 'react';
import { saveBlob } from '../core/storage/share';
import { useStore } from './store';
import { T } from './text';

interface Props {
  /** Link that opens a copy of the current plan. */
  link(): string;
  /** The farm as a PNG, or undefined when the map is not ready. */
  png(grid: boolean): Promise<Blob | undefined>;
}

type Status = { kind: 'copied' | 'manual' | 'saving' | 'saved' | 'error'; text?: string } | null;

export function SharePanel({ link, png }: Props) {
  const showGrid = useStore((s) => s.showGrid);
  const name = useStore((s) => s.committed.name);
  const [grid, setGrid] = useState(showGrid);
  const [status, setStatus] = useState<Status>(null);

  const copy = async () => {
    const url = link();
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(url);
      setStatus({ kind: 'copied' });
    } catch {
      setStatus({ kind: 'manual', text: url });
    }
  };

  const save = async () => {
    setStatus({ kind: 'saving' });
    try {
      const blob = await png(grid);
      if (!blob) throw new Error('map not ready');
      const file = `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'farm'}.png`;
      setStatus((await saveBlob(blob, file)) ? { kind: 'saved' } : null);
    } catch (e) {
      console.error(e);
      setStatus({ kind: 'error' });
    }
  };

  return (
    <div className="popover share-pop" role="region" aria-label={T.share}>
      <button type="button" className="list-btn" onClick={() => void copy()}>{T.shareLink}</button>
      <div className="share-png">
        <label className="zone-row">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
          {T.pngGrid}
        </label>
        <button type="button" className="list-btn" disabled={status?.kind === 'saving'} onClick={() => void save()}>{T.savePng}</button>
      </div>
      {status && (
        <p className="share-status" role="status">
          {status.kind === 'copied' ? T.linkCopied : status.kind === 'manual' ? T.linkManual : status.kind === 'saving' ? T.pngSaving
            : status.kind === 'saved' ? T.pngSaved : T.pngFailed}
        </p>
      )}
      {status?.kind === 'manual' && (
        <input className="search" readOnly value={status.text} aria-label={T.shareLink} autoFocus onFocus={(e) => e.currentTarget.select()} />
      )}
    </div>
  );
}
