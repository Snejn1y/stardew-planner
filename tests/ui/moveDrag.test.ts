import { describe, expect, it } from 'vitest';
import { mayStartMoveDrag } from '../../src/ui/moveDrag';

type T = 'pen' | 'touch' | 'mouse';
const active = (...e: [number, T][]) => new Map<number, T>(e);

describe('mayStartMoveDrag (select mode: a pointer going down on the selection)', () => {
  it('a lone pen, mouse (left button) or finger may start it', () => {
    expect(mayStartMoveDrag(active([1, 'pen']), { pointerId: 1, pointerType: 'pen', button: 0 })).toBe(true);
    expect(mayStartMoveDrag(active([1, 'mouse']), { pointerId: 1, pointerType: 'mouse', button: 0 })).toBe(true);
    expect(mayStartMoveDrag(active([1, 'touch']), { pointerId: 1, pointerType: 'touch', button: 0 })).toBe(true);
  });
  it('the Pencil still drags while a palm (touch) rests on the screen', () => {
    expect(mayStartMoveDrag(active([4, 'touch'], [5, 'touch'], [9, 'pen']), { pointerId: 9, pointerType: 'pen', button: 0 })).toBe(true);
    expect(mayStartMoveDrag(active([4, 'touch'], [9, 'mouse']), { pointerId: 9, pointerType: 'mouse', button: 0 })).toBe(true);
  });
  it('a second finger (pinch) never starts it; a non-left mouse button never does', () => {
    expect(mayStartMoveDrag(active([4, 'touch'], [5, 'touch']), { pointerId: 5, pointerType: 'touch', button: 0 })).toBe(false);
    expect(mayStartMoveDrag(active([1, 'mouse']), { pointerId: 1, pointerType: 'mouse', button: 1 })).toBe(false);
  });
  it('a second non-touch pointer does not start another drag', () => {
    expect(mayStartMoveDrag(active([1, 'mouse'], [9, 'pen']), { pointerId: 9, pointerType: 'pen', button: 0 })).toBe(false);
  });
});
