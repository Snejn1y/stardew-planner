import { describe, it, expect } from 'vitest';
import { History, type Command } from '../../src/core/history';

const add = (n: number): Command<number[]> => ({ apply: (s) => [...s, n], revert: (s) => s.filter((x) => x !== n) });

describe('History', () => {
  it('a stroke of 5 pushes undoes in one step', () => {
    const h = new History<number[]>([]);
    h.begin(); for (let i = 0; i < 5; i++) h.push(add(i)); h.end();
    expect(h.state).toHaveLength(5);
    expect(h.undo()).toBe(true);
    expect(h.state).toEqual([]);
    expect(h.redo()).toBe(true);
    expect(h.state).toEqual([0, 1, 2, 3, 4]);
  });
  it('ungrouped pushes undo one by one', () => {
    const h = new History<number[]>([]);
    h.push(add(1)); h.push(add(2));
    h.undo();
    expect(h.state).toEqual([1]);
  });
  it('push after undo clears redo', () => {
    const h = new History<number[]>([]);
    h.push(add(1)); h.undo();
    expect(h.canRedo()).toBe(true);
    h.push(add(2));
    expect(h.canRedo()).toBe(false);
    expect(h.redo()).toBe(false);
  });
  it('empty group is discarded', () => {
    const h = new History<number[]>([]);
    h.begin(); h.end();
    expect(h.canUndo()).toBe(false);
    expect(h.undo()).toBe(false);
  });
  it('undo with open group closes it first', () => {
    const h = new History<number[]>([]);
    h.begin(); h.push(add(1)); h.push(add(2));
    expect(h.undo()).toBe(true);
    expect(h.state).toEqual([]);
  });
});
