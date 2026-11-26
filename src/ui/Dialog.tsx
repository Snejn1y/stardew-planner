/** In-app confirm dialog (browser dialogs are not used). */
import { useEffect, useRef } from 'react';
import { T } from './text';

interface Props {
  title: string;
  message?: string;
  confirmLabel: string;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: Props) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="backdrop" onClick={onCancel}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="dlg-title">{title}</h2>
        {message && <p>{message}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>{T.cancel}</button>
          <button type="button" className="btn btn-primary" ref={ok} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Shown when the current plan could not be saved and the user is about to leave it. */
export function UnsavedDialog({ onChoose }: { onChoose(c: 'save' | 'go' | 'cancel'): void }) {
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => { save.current?.focus(); }, []);
  return (
    <div className="backdrop" onClick={() => onChoose('cancel')}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="unsaved-title">{T.unsavedTitle}</h2>
        <p>{T.unsavedHint}</p>
        <div className="dialog-actions dialog-actions-wrap">
          <button type="button" className="btn" onClick={() => onChoose('cancel')}>{T.cancel}</button>
          <button type="button" className="btn btn-danger" onClick={() => onChoose('go')}>{T.goAnyway}</button>
          <button type="button" className="btn btn-primary" ref={save} onClick={() => onChoose('save')}>{T.saveAsFile}</button>
        </div>
      </div>
    </div>
  );
}
