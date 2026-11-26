/** Plan warnings ("placeable but won't work" / over the limit); tapping one selects and shows the placement. */
import { useStore } from './store';
import { T, warningText } from './text';

export function WarningsList({ onPick }: { onPick(uid: string): void }) {
  const { warnings, catalog, plan } = useStore((st) => ({ warnings: st.warnings, catalog: st.catalog, plan: st.committed }));
  if (warnings.length === 0) return <p className="empty">{T.warningsEmpty}</p>;
  const itemIdOf = (uid: string) => plan.placements.find((p) => p.uid === uid)?.itemId;
  return (
    <ul className="list">
      {warnings.map((w, i) => {
        const uid = w.kind === 'onePerFarm' ? w.uids[0] : w.uid;
        return (
          <li key={`${w.kind}:${uid}:${i}`}>
            <button type="button" className="list-btn" onClick={() => onPick(uid)}>{warningText(w, catalog, itemIdOf)}</button>
          </li>
        );
      })}
    </ul>
  );
}
