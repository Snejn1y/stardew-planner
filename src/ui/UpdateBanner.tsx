/** "New version available" banner. The button is disabled while a stroke is active (never reload mid-stroke). */
import { T } from './text';

export function UpdateBanner({ stroking, onUpdate }: { stroking: boolean; onUpdate: () => void }) {
  return (
    <div className="notice" role="status">
      <p>{T.updateAvailable}</p>
      <button type="button" className="btn btn-primary" disabled={stroking} onClick={() => { if (!stroking) onUpdate(); }}>{T.updateNow}</button>
    </div>
  );
}
