import { test, expect, type Page } from '@playwright/test';
import lz from 'lz-string';
const { compressToEncodedURIComponent } = lz;

const AREA = { x: 5, y: 9 };

interface Hook {
  plan(): { name: string; placements: { itemId: string; x: number; y: number }[] };
  camera(): { x: number; y: number; scale: number };
  setCamera(c: { x: number; y: number; scale: number }): void;
}
const hook = (page: Page) => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan());

async function ready(page: Page) {
  await expect(page.locator('canvas[data-scene]')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
}

async function tileCenter(page: Page, tx: number, ty: number) {
  return page.evaluate(({ tx, ty }) => {
    const cam = (window as unknown as { __planner: Hook }).__planner.camera();
    const r = document.querySelector('canvas[data-scene]')!.getBoundingClientRect();
    return { x: r.left + ((tx + 0.5) * 16 - cam.x) * cam.scale, y: r.top + ((ty + 0.5) * 16 - cam.y) * cam.scale };
  }, { tx, ty });
}

/** Stored plans straight from IndexedDB. */
const stored = (page: Page) => page.evaluate(() => new Promise<{ name: string; data: string }[]>((resolve, reject) => {
  const open = indexedDB.open('sfp', 1);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction('plans').objectStore('plans').getAll();
    all.onsuccess = () => { open.result.close(); resolve(all.result); };
  };
}));

test('two placed items survive a reload (autosave)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sfp.selected', '(O)645'));
  await page.goto('/?farm=standard&debug=1');
  await ready(page);
  await page.evaluate(({ x, y }) => (window as unknown as { __planner: Hook }).__planner.setCamera({ x: (x - 2) * 16, y: (y - 2) * 16, scale: 3 }), AREA);
  const before = (await hook(page)).placements.length;
  for (const dx of [0, 2]) {
    const p = await tileCenter(page, AREA.x + dx, AREA.y);
    await page.mouse.click(p.x, p.y);
  }
  expect((await hook(page)).placements).toHaveLength(before + 2);
  await expect.poll(async () => (await stored(page)).some((p) => (JSON.parse(p.data).placements as unknown[]).length === before + 2), { timeout: 10_000 }).toBe(true);
  await page.reload();
  await ready(page);
  expect((await hook(page)).placements).toHaveLength(before + 2);
  expect(await stored(page)).toHaveLength(1);
});

test('a link with an unknown item id loads as a new plan with a notice, and does not import twice', async ({ page }) => {
  const plan = {
    version: 1, name: 'Link plan', farm: 'standard', season: 'spring',
    placements: [{ uid: 'a', itemId: '(O)645', x: AREA.x, y: AREA.y }, { uid: 'b', itemId: '(O)no-such-item', x: AREA.x + 1, y: AREA.y }],
  };
  await page.goto(`/?debug=1#p=${compressToEncodedURIComponent(JSON.stringify(plan))}`);
  await ready(page);
  const notice = page.getByRole('status').filter({ hasText: '(O)no-such-item' });
  await expect(notice).toBeVisible();
  expect((await hook(page)).placements.map((p) => p.itemId)).toEqual(['(O)645']);
  expect(page.url()).not.toContain('#p=');
  await notice.getByRole('button', { name: 'Закрити повідомлення' }).click();
  await expect(notice).toBeHidden();
  await expect.poll(async () => (await stored(page)).length, { timeout: 10_000 }).toBe(1);

  await page.reload();
  await ready(page);
  expect((await hook(page)).name).toBe('Link plan');
  await expect(page.getByRole('status').filter({ hasText: '(O)no-such-item' })).toHaveCount(0);
  expect(await stored(page)).toHaveLength(1);
});

test('a broken link shows a message and the app still starts', async ({ page }) => {
  await page.goto('/?debug=1#p=garbage');
  await ready(page);
  await expect(page.getByRole('alert')).toContainText('Не вдалося');
});

test('plans dialog lists plans and shows a share link', async ({ page }) => {
  await page.goto('/?farm=standard&debug=1');
  await ready(page);
  await page.getByRole('button', { name: 'План', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Мої плани' }).click();
  const dlg = page.getByRole('dialog', { name: 'Мої плани' });
  await expect(dlg.locator('.plan-meta')).toContainText('Стандартна ферма');
  await dlg.getByRole('button', { name: 'Копіювати посилання' }).click();
  await expect(dlg.getByRole('textbox')).toHaveValue(/#p=/);
  await dlg.getByRole('button', { name: 'Дублювати' }).click();
  await expect(dlg.getByText('(копія)')).toBeVisible();
});
