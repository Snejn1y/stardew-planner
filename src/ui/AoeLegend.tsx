/** While every zone is shown: what each colour and mark on the map means. */
import { AOE_COLORS, CROW_COLOR, DRY_COLOR } from '../stardew/render/aoeStyle';
import { useStore } from './store';
import { T } from './text';

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export function AoeLegend() {
  const on = useStore((s) => s.showAllAoe);
  if (!on) return null;
  return (
    <div className="aoe-legend" data-overlay="" role="note" aria-label={T.allAoe}>
      <span><i className="sw is-fill" style={{ background: hex(AOE_COLORS.water) }} />{T.legendWater}</span>
      <span><i className="sw" style={{ borderColor: hex(AOE_COLORS.scarecrow) }} />{T.legendScarecrow}</span>
      <span><i className="sw" style={{ borderColor: hex(AOE_COLORS.bees) }} />{T.legendBees}</span>
      <span><i className="sw" style={{ borderColor: hex(AOE_COLORS.junimo) }} />{T.legendJunimo}</span>
      <span><i className="sw is-dry" style={{ borderColor: hex(DRY_COLOR) }} />{T.legendDry}</span>
      <span><i className="sw is-crow" style={{ borderTopColor: hex(CROW_COLOR) }} />{T.legendCrows}</span>
    </div>
  );
}
