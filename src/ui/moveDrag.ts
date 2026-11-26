/** When a pointer going down on the selected placement (select mode) may start dragging it. */
import type { PointerLike } from '../core/input/controller';

type Down = Pick<PointerLike, 'pointerId' | 'pointerType' | 'button'>;

/**
 * `active` holds every pointer currently down (including `p`), by id. A pen or mouse ignores resting touches (a palm
 * on the screen while drawing with the Pencil) and only needs to be the sole non-touch pointer; a finger must be the
 * only pointer at all (a second finger is a pinch). A mouse drags with the left button only.
 */
export function mayStartMoveDrag(active: ReadonlyMap<number, PointerLike['pointerType']>, p: Down): boolean {
  if (p.pointerType === 'mouse' && p.button !== 0) return false;
  if (p.pointerType === 'touch') return active.size === 1;
  let others = 0;
  for (const [id, type] of active) if (id !== p.pointerId && type !== 'touch') others++;
  return others === 0;
}
