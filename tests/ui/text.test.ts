import { describe, expect, it } from 'vitest';
import { warningText } from '../../src/ui/text';
import { catalog } from '../stardew/rules/helpers';

describe('warningText', () => {
  it('trellisNoPath names the crop (and how many more are in the group) in Ukrainian', () => {
    const of = (uid: string) => (uid.startsWith('b') ? 'crop:473' : undefined);
    expect(warningText({ kind: 'trellisNoPath', uids: ['b1'] }, catalog, of)).toBe('Green Bean: культура на опорі без проходу — не зібрати врожай');
    expect(warningText({ kind: 'trellisNoPath', uids: ['b1', 'b2', 'b3'] }, catalog, of))
      .toBe('Green Bean та ще 2: культури на опорі без проходу — не зібрати врожай');
  });
});
