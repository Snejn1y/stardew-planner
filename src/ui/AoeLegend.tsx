/** While zones are shown farm-wide: what the shown colours and gap marks mean (only the kinds turned on). */
import { AOE_COLORS, CROW_COLOR, DRY_COLOR } from '../stardew/render/aoeStyle';
import { useStore } from './store';
import { T, ZONE_NAMES } from './text';

export const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function AoeLegend() {
  const kinds = useStore((s) => s.aoeKinds);
  if (!kinds.length) return null;
  return (
    <div className="aoe-legend" data-overlay="" role="note" aria-label={T.legend}>
      {kinds.map((k) => (
        <span key={k}>
          <i className={`sw${k === 'water' ? ' is-fill' : ''}`} style={k === 'water' ? { background: hex(AOE_COLORS[k]) } : { borderColor: hex(AOE_COLORS[k]) }} />
          {ZONE_NAMES[k]}
        </span>
      ))}
      {kinds.includes('water') && <span><i className="sw is-dry" style={{ borderColor: hex(DRY_COLOR) }} />{T.legendDry}</span>}
      {kinds.includes('scarecrow') && <span><i className="sw is-crow" style={{ borderTopColor: hex(CROW_COLOR) }} />{T.legendCrows}</span>}
    </div>
  );
}
