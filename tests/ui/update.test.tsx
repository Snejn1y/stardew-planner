import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { outdatedDataCaches, shouldCheckForUpdate } from '../../src/pwa/update';
import { UpdateBanner } from '../../src/ui/UpdateBanner';

describe('update banner', () => {
  it('is enabled when idle and disabled while a stroke is active', () => {
    const idle = renderToStaticMarkup(<UpdateBanner stroking={false} onUpdate={() => {}} />);
    const busy = renderToStaticMarkup(<UpdateBanner stroking onUpdate={() => {}} />);
    expect(idle).toContain('Доступна нова версія');
    expect(idle).toContain('Оновити');
    expect(idle).not.toContain('disabled');
    expect(busy).toContain('disabled');
  });
});

describe('update checks', () => {
  it('throttles to once per hour', () => {
    expect(shouldCheckForUpdate(0, 59 * 60_000)).toBe(false);
    expect(shouldCheckForUpdate(0, 60 * 60_000)).toBe(true);
  });
  it('removes only game-data caches of other versions', () => {
    expect(outdatedDataCaches(['game-data-aaa', 'game-data-bbb', 'workbox-precache-v2', 'game-data'], 'bbb'))
      .toEqual(['game-data-aaa', 'game-data']);
  });
});
