import { test, expect, type Page } from '@playwright/test';

// Open 6x6 area on the Standard farm (tests/stardew/rules/helpers findOpenArea(standard, 6) → (5, 9)).
const AREA = { x: 5, y: 9 };
const SPRINKLER = '(O)645';

interface Cam { x: number; y: number; scale: number }
interface Hook {
  plan(): { placements: { itemId: string; x: number; y: number }[] };
  camera(): Cam;
  setCamera(c: Cam): void;
}

/** Opens the app with the Iridium Sprinkler as the (remembered, unpinned) tool item unless `selected` says otherwise. */
async function openApp(page: Page, selected: string | null = SPRINKLER) {
  await page.addInitScript((id) => { if (id && !sessionStorage.getItem('seeded')) { localStorage.setItem('sfp.selected', id); sessionStorage.setItem('seeded', '1'); } }, selected);
  await page.goto('/?farm=standard&debug=1');
  const canvas = page.locator('canvas[data-scene]');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  return canvas;
}

const camera = (page: Page) => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.camera());
const countOf = (page: Page, itemId: string) => page.evaluate(
  (id) => (window as unknown as { __planner: Hook }).__planner.plan().placements.filter((p) => p.itemId === id).length, itemId);
const placementCount = (page: Page) => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements.length);

/** Zoom in on the test area so each tile is 48 screen px. */
async function zoomToArea(page: Page) {
  await page.evaluate(({ x, y }) => {
    (window as unknown as { __planner: Hook }).__planner.setCamera({ x: (x - 2) * 16, y: (y - 2) * 16, scale: 3 });
  }, AREA);
}

/** Page coordinates of a tile's centre. */
async function tileCenter(page: Page, tx: number, ty: number) {
  return page.evaluate(({ tx, ty }) => {
    const cam = (window as unknown as { __planner: Hook }).__planner.camera();
    const r = document.querySelector('canvas[data-scene]')!.getBoundingClientRect();
    return { x: r.left + ((tx + 0.5) * 16 - cam.x) * cam.scale, y: r.top + ((ty + 0.5) * 16 - cam.y) * cam.scale };
  }, { tx, ty });
}

/** Synthetic Apple Pencil events: one pointer id, pointerType 'pen'. */
async function pen(page: Page, selector: string, points: { x: number; y: number }[]) {
  await page.evaluate(({ selector, points }) => {
    const el = document.querySelector(selector)!;
    const fire = (type: string, p: { x: number; y: number }, buttons: number) => el.dispatchEvent(new PointerEvent(type, {
      pointerId: 7, pointerType: 'pen', isPrimary: true, clientX: p.x, clientY: p.y, button: type === 'pointermove' ? -1 : 0,
      buttons, pressure: buttons ? 0.5 : 0, bubbles: true, cancelable: true, composed: true,
    }));
    fire('pointerdown', points[0], 1);
    for (const p of points.slice(1)) fire('pointermove', p, 1);
    fire('pointerup', points[points.length - 1], 0);
  }, { selector, points });
}

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Інструменти' });

async function pickFromCatalog(page: Page, query: string, name: string) {
  await page.getByRole('button', { name: 'Каталог' }).click();
  await page.getByRole('searchbox', { name: 'Пошук' }).fill(query);
  await page.getByRole('dialog', { name: 'Каталог' }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Каталог' })).toBeHidden();
}

test.describe('pencil', () => {
  test.skip(({ browserName }) => browserName !== 'webkit', 'pen events run on ipad-webkit');

  test('the selected item stays selected after every placement', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Каталог' }).click();
    await page.getByRole('searchbox', { name: 'Пошук' }).fill('iridium spr');
    await page.getByRole('dialog', { name: 'Каталог' }).getByRole('button', { name: 'Iridium Sprinkler', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Каталог' })).toBeHidden();
    const item = toolbar(page).getByRole('button', { name: 'Iridium Sprinkler', exact: true });
    await expect(item).toHaveAttribute('aria-pressed', 'true');

    await zoomToArea(page);
    for (const [tx, ty] of [[AREA.x, AREA.y], [AREA.x + 2, AREA.y + 1], [AREA.x + 4, AREA.y + 3]]) {
      await pen(page, 'canvas[data-scene]', [await tileCenter(page, tx, ty)]);
      await expect(item).toHaveAttribute('aria-pressed', 'true');
    }
    expect(await countOf(page, SPRINKLER)).toBe(3);
    await expect(item).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Підрахунок' }).click();
    await expect(page.getByText('3 × Iridium Sprinkler')).toBeVisible();
  });

  test('✋ toggles pan: a drag moves the camera and places nothing; off again, a tap places', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const before = await placementCount(page);
    const hand = page.getByRole('button', { name: 'Рух мапи' });
    await hand.click();
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
    const cam0 = await camera(page);
    const a = await tileCenter(page, AREA.x + 2, AREA.y + 2);
    await pen(page, 'canvas[data-scene]', [a, { x: a.x + 40, y: a.y + 30 }, { x: a.x + 90, y: a.y + 60 }]);
    const cam1 = await camera(page);
    expect(cam1.x).toBeCloseTo(cam0.x - 90 / cam0.scale, 5);
    expect(cam1.y).toBeCloseTo(cam0.y - 60 / cam0.scale, 5);
    expect(await placementCount(page)).toBe(before);

    await hand.click();
    await expect(hand).toHaveAttribute('aria-pressed', 'false');
    await pen(page, 'canvas[data-scene]', [await tileCenter(page, AREA.x + 1, AREA.y + 1)]);
    expect(await countOf(page, SPRINKLER)).toBe(1);
    expect(await placementCount(page)).toBe(before + 1);
  });

  test('select mode: drag moves the selected placement; an invalid drop snaps back', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    await pen(page, 'canvas[data-scene]', [await at(3, 0)]);
    await page.getByRole('button', { name: 'Вибір' }).click();
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    await expect(page.getByRole('button', { name: 'Видалити' })).toBeVisible();
    await pen(page, 'canvas[data-scene]', [await at(0, 0), await at(1, 1), await at(1, 2)]);
    const where = () => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements
      .filter((p) => p.itemId === '(O)645').map((p) => [p.x, p.y]));
    expect(await where()).toEqual([[AREA.x + 1, AREA.y + 2], [AREA.x + 3, AREA.y]]);
    await pen(page, 'canvas[data-scene]', [await at(1, 2), await at(2, 1), await at(3, 0)]);
    expect(await where()).toEqual([[AREA.x + 1, AREA.y + 2], [AREA.x + 3, AREA.y]]);
    await page.getByRole('button', { name: 'Видалити' }).click();
    expect(await where()).toEqual([[AREA.x + 3, AREA.y]]);
  });

  test('select mode: a drag over empty ground selects a group; dragging one of it moves them all', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    for (const [tx, ty] of [[0, 0], [1, 0], [0, 1]]) await pen(page, 'canvas[data-scene]', [await at(tx, ty)]);
    await page.getByRole('button', { name: 'Вибір' }).click();
    // Rectangle from an empty tile across the three sprinklers.
    await pen(page, 'canvas[data-scene]', [await at(2, 2), await at(1, 1), await at(0, 0)]);
    await expect(page.getByRole('status').filter({ hasText: 'Вибрано: 3' })).toBeVisible();
    await pen(page, 'canvas[data-scene]', [await at(1, 0), await at(2, 1), await at(3, 2)]);
    const where = () => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements
      .filter((p) => p.itemId === '(O)645').map((p) => [p.x, p.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
    expect(await where()).toEqual([[AREA.x + 2, AREA.y + 2], [AREA.x + 2, AREA.y + 3], [AREA.x + 3, AREA.y + 2]]);
    await page.getByRole('button', { name: 'Скасувати' }).click();
    expect(await where()).toEqual([[AREA.x, AREA.y], [AREA.x, AREA.y + 1], [AREA.x + 1, AREA.y]]);
  });

  test('furniture turns before placing and after, with the Повернути button', async ({ page }) => {
    await openApp(page, null);
    await pickFromCatalog(page, 'oak bench', 'Oak Bench');
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    const rotate = toolbar(page).getByRole('button', { name: 'Повернути (R)' });
    await expect(rotate).toContainText('1/4');
    await rotate.click();
    await expect(rotate).toContainText('2/4');
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    const ids = () => page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements
      .filter((p) => p.itemId.startsWith('(F)192')).map((p) => p.itemId));
    expect(await ids()).toEqual(['(F)192@1']);
    await page.getByRole('button', { name: 'Вибір' }).click();
    await pen(page, 'canvas[data-scene]', [await at(0, 1)]);
    await rotate.click();
    expect(await ids()).toEqual(['(F)192@2']);
    await expect(rotate).toContainText('3/4');
  });

  test('the eyedropper takes a placed item and goes back to placing it', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]); // the default item
    const first = await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements.at(-1)!.itemId);
    await toolbar(page).getByRole('button', { name: /^Піпетка/ }).click();
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    await expect(toolbar(page).getByRole('button', { name: /^Піпетка/ })).toHaveAttribute('aria-pressed', 'false');
    await pen(page, 'canvas[data-scene]', [await at(2, 0)]);
    const ids = await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements.map((p) => p.itemId));
    expect(ids.filter((id) => id === first).length).toBe(2);
  });

  test('select mode: the Pencil drags the selection while a palm rests on the screen', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    await page.getByRole('button', { name: 'Вибір' }).click();
    await pen(page, 'canvas[data-scene]', [await at(0, 0)]);
    await expect(page.getByRole('button', { name: 'Видалити' })).toBeVisible();
    const palm = await at(4, 4);
    const touch = (type: string) => page.evaluate(({ type, palm }) => {
      document.querySelector('canvas[data-scene]')!.dispatchEvent(new PointerEvent(type, {
        pointerId: 20, pointerType: 'touch', isPrimary: true, clientX: palm.x, clientY: palm.y, button: 0,
        buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true,
      }));
    }, { type, palm });
    await touch('pointerdown');
    await pen(page, 'canvas[data-scene]', [await at(0, 0), await at(1, 1), await at(2, 1)]);
    await touch('pointerup');
    const where = await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan().placements
      .filter((p) => p.itemId === '(O)645').map((p) => [p.x, p.y]));
    expect(where).toEqual([[AREA.x + 2, AREA.y + 1]]);
  });

  test('a refused tap places nothing and says why (no hover needed)', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const p = await tileCenter(page, AREA.x, AREA.y);
    await pen(page, 'canvas[data-scene]', [p]);
    expect(await countOf(page, SPRINKLER)).toBe(1);
    await expect(page.locator('.refusal-hint')).toHaveCount(0);
    await pen(page, 'canvas[data-scene]', [p]);
    expect(await countOf(page, SPRINKLER)).toBe(1);
    await expect(page.getByRole('status').filter({ hasText: 'Місце зайняте' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Місце зайняте' })).toBeHidden({ timeout: 4000 });
  });

  test('fences connect to their neighbours, and update when a neighbour is erased', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Каталог' }).click();
    await page.getByRole('searchbox', { name: 'Пошук' }).fill('wood fence');
    await page.getByRole('dialog', { name: 'Каталог' }).getByRole('button', { name: 'Wood Fence', exact: true }).click();
    await zoomToArea(page);
    const at = (tx: number) => tileCenter(page, AREA.x + tx, AREA.y);
    await pen(page, 'canvas[data-scene]', [await at(0), await at(1), await at(2)]);
    const pieces = () => page.evaluate(() => {
      const h = (window as unknown as { __planner: Hook & { scene: { pieceOf(uid: string): string | undefined } } }).__planner;
      return h.plan().placements.filter((p) => p.itemId === 'fence:322').sort((a, b) => a.x - b.x)
        .map((p) => h.scene.pieceOf((p as unknown as { uid: string }).uid));
    });
    // Fence.fenceDrawGuide: 100 → 10 (left end), 110 → 7 (middle), 10 → 9 (right end); 48 px texture, 16x32 pieces.
    await expect.poll(pieces).toEqual(['16,96', '16,64', '0,96']);
    await page.getByRole('button', { name: 'Гумка' }).click();
    await pen(page, 'canvas[data-scene]', [await at(2)]);
    await expect.poll(pieces).toEqual(['16,96', '0,96']);
  });

  test('eraser: a drag clears wood paths under objects; a tap removes only the top one', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const at = (tx: number) => tileCenter(page, AREA.x + tx, AREA.y);
    await pickFromCatalog(page, 'wood path', 'Wood Path');
    await pen(page, 'canvas[data-scene]', [await at(0), await at(4)]);
    await pickFromCatalog(page, 'iridium spr', 'Iridium Sprinkler');
    for (const tx of [1, 3]) await pen(page, 'canvas[data-scene]', [await at(tx)]);
    expect(await countOf(page, '(FL)6')).toBe(5);
    await page.getByRole('button', { name: 'Гумка' }).click();
    await pen(page, 'canvas[data-scene]', [await at(3)]); // tap: only the sprinkler
    expect(await countOf(page, SPRINKLER)).toBe(1);
    expect(await countOf(page, '(FL)6')).toBe(5);
    await pen(page, 'canvas[data-scene]', [await at(0), await at(4)]); // one fast sample across the row
    expect(await countOf(page, SPRINKLER)).toBe(0);
    expect(await countOf(page, '(FL)6')).toBe(0);
    await page.getByRole('button', { name: 'Скасувати' }).click();
    expect(await countOf(page, SPRINKLER)).toBe(1);
    expect(await countOf(page, '(FL)6')).toBe(5);
  });

  test('strip: only pinned items; the selected one shows as a temporary slot; long press → unpin', async ({ page }) => {
    await openApp(page, null);
    const strip = toolbar(page).locator('.item-strip');
    await expect(strip).toHaveText('Закріпіть предмети з каталогу ★');
    await pickFromCatalog(page, 'wood path', 'Wood Path');
    const path = toolbar(page).getByRole('button', { name: 'Wood Path', exact: true });
    await expect(path).toHaveAttribute('aria-pressed', 'true');
    await expect(path).toHaveClass(/is-temp/);
    await toolbar(page).getByRole('button', { name: 'Wood Path: закріпити' }).click();
    await expect(path).not.toHaveClass(/is-temp/);
    await pickFromCatalog(page, 'iridium spr', 'Iridium Sprinkler');
    await expect(strip.getByRole('button', { pressed: true })).toHaveAccessibleName('Iridium Sprinkler');
    await expect(strip.locator('.item-btn')).toHaveCount(2); // temporary sprinkler + pinned path

    // Long press with the Pencil on the pinned path: a menu, no selection.
    await page.evaluate(() => {
      const el = [...document.querySelectorAll('.item-strip .item-btn')].find((b) => b.getAttribute('aria-label') === 'Wood Path')!;
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'pen', isPrimary: true, button: 0, buttons: 1, bubbles: true }));
    });
    const menu = page.getByRole('menu', { name: 'Wood Path: дії' });
    await expect(menu).toBeVisible();
    // Centred above the slot on the first open.
    const mb = (await menu.boundingBox())!;
    const sb = (await strip.locator('[data-pin="(FL)6"]').boundingBox())!;
    expect(Math.abs(mb.x + mb.width / 2 - (sb.x + sb.width / 2)) < 2 || mb.x <= 8.5).toBe(true);
    expect(mb.y + mb.height).toBeLessThanOrEqual(sb.y);
    await page.evaluate(() => {
      const el = [...document.querySelectorAll('.item-strip .item-btn')].find((b) => b.getAttribute('aria-label') === 'Wood Path')! as HTMLElement;
      el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'pen', isPrimary: true, button: 0, buttons: 0, bubbles: true }));
      el.click();
    });
    await expect(toolbar(page).getByRole('button', { name: 'Iridium Sprinkler', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await menu.getByRole('menuitem', { name: 'Відкріпити' }).click();
    await expect(menu).toBeHidden();
    await expect(strip.locator('.item-btn')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('canvas[data-scene]')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
    await expect(toolbar(page).getByRole('button', { name: 'Iridium Sprinkler', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(strip.locator('.item-btn')).toHaveCount(1);
  });

  test('rectangle with a fence draws a frame by default; Заливка fills', async ({ page }) => {
    await openApp(page);
    await pickFromCatalog(page, 'wood fence', 'Wood Fence');
    await page.getByRole('button', { name: 'Прямокутник: рамка або заливка' }).click();
    const group = page.getByRole('group', { name: 'Варіант прямокутника' });
    await expect(group.getByRole('button', { name: 'Рамка' })).toHaveAttribute('aria-pressed', 'true');
    await zoomToArea(page);
    const at = (tx: number, ty: number) => tileCenter(page, AREA.x + tx, AREA.y + ty);
    await pen(page, 'canvas[data-scene]', [await at(0, 0), await at(2, 1), await at(3, 2)]);
    const fences = () => page.evaluate(({ x, y }) => (window as unknown as { __planner: Hook }).__planner.plan().placements
      .filter((p) => p.itemId === 'fence:322').map((p) => `${p.x - x},${p.y - y}`).sort(), AREA);
    expect(await fences()).toEqual(['0,0', '0,1', '0,2', '1,0', '1,2', '2,0', '2,2', '3,0', '3,1', '3,2']);
    await page.getByRole('button', { name: 'Скасувати' }).click();
    expect(await fences()).toEqual([]);
    await group.getByRole('button', { name: 'Заливка' }).click();
    await pen(page, 'canvas[data-scene]', [await at(0, 0), await at(3, 2)]);
    expect(await fences()).toHaveLength(12);
  });

  test('a minimap tap moves the camera', async ({ page }) => {
    await openApp(page);
    await zoomToArea(page);
    const cam0 = await camera(page);
    const box = (await page.locator('canvas[data-minimap]').boundingBox())!;
    await pen(page, 'canvas[data-minimap]', [{ x: box.x + box.width * 0.8, y: box.y + box.height * 0.8 }]);
    const cam1 = await camera(page);
    expect(cam1.x).toBeGreaterThan(cam0.x + 200);
    expect(cam1.y).toBeGreaterThan(cam0.y + 200);
  });
});

test('the grid button turns the grid off and on, and it stays as set after a reload', async ({ page }) => {
  await openApp(page);
  const grid = page.getByRole('button', { name: 'Сітка' });
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Сітка' })).toHaveAttribute('aria-pressed', 'false');
});

test('share: the farm saves as a PNG, the link opens the plan', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'downloads are checked on desktop');
  await openApp(page);
  await page.getByRole('button', { name: 'Поділитися' }).click();
  const panel = page.getByRole('region', { name: 'Поділитися' });
  await expect(panel.getByRole('checkbox', { name: 'Із сіткою' })).toBeChecked();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Зберегти картинку ферми (PNG)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  await expect(panel.getByRole('status')).toHaveText('Картинку збережено');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await panel.getByRole('button', { name: 'Копіювати посилання' }).click();
  await expect(panel.getByRole('status')).toHaveText('Посилання скопійовано');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('#p=');
});

test('the zones menu shows only the chosen kinds, with their legend', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Зони дії' }).click();
  const menu = page.getByRole('group', { name: 'Зони дії' });
  await menu.getByRole('checkbox', { name: 'Опудала' }).check();
  const legend = page.getByRole('note', { name: 'Легенда зон' });
  await expect(legend).toContainText('Без опудала');
  await expect(legend).not.toContainText('Полив');
  await menu.getByRole('button', { name: 'Усі' }).click();
  await expect(legend).toContainText('Полив');
  await menu.getByRole('button', { name: 'Сховати' }).click();
  await expect(legend).toBeHidden();
});

test('mouse wheel scrolls the catalog tabs sideways', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'mouse wheel on desktop');
  await openApp(page);
  await page.getByRole('button', { name: 'Каталог' }).click();
  const tabs = page.getByRole('tablist');
  await page.setViewportSize({ width: 700, height: 800 }); // narrow: the tabs overflow
  await tabs.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => tabs.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('switching farm asks first and never changes the current plan', async ({ page }) => {
  await openApp(page);
  await zoomToArea(page);
  const p = await tileCenter(page, AREA.x, AREA.y);
  await page.mouse.click(p.x, p.y);
  const before = await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan());
  const farm = page.getByRole('combobox', { name: 'Ферма' });
  await farm.selectOption('beach');
  const dialog = page.getByRole('alertdialog', { name: 'Новий план для «Пляжна ферма»?' });
  await expect(dialog).toBeVisible();
  await expect(farm).toHaveValue('standard');
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan())).toEqual(before);

  await page.getByRole('combobox', { name: 'Сезон' }).selectOption('winter');
  const winter = await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.plan());
  expect(winter.placements).toEqual(before.placements);

  await farm.selectOption('beach');
  await dialog.getByRole('button', { name: 'Новий план' }).click();
  await expect(farm).toHaveValue('beach');
  await expect(page.locator('canvas[data-scene]')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  expect(await countOf(page, SPRINKLER)).toBe(0);
  expect(before.placements.filter((q) => q.itemId === SPRINKLER)).toHaveLength(1);
});

test('tapping a warning shows the placement without changing the tool or the item', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Каталог' }).click();
  await page.getByRole('searchbox', { name: 'Пошук' }).fill('gold clock');
  await page.getByRole('dialog', { name: 'Каталог' }).getByRole('button', { name: 'Gold Clock', exact: true }).click();
  await page.getByRole('button', { name: 'Прямокутник' }).click();
  await zoomToArea(page);
  for (const [tx, ty] of [[AREA.x, AREA.y], [AREA.x, AREA.y + 3]]) {
    const p = await tileCenter(page, tx, ty);
    await page.mouse.click(p.x, p.y);
  }
  expect(await countOf(page, '(BLD)Gold Clock')).toBe(2);
  await page.evaluate(() => (window as unknown as { __planner: Hook }).__planner.setCamera({ x: 600, y: 500, scale: 1 }));
  await page.getByRole('button', { name: 'Попередження' }).click();
  await page.getByRole('region', { name: 'Попередження' }).getByRole('button', { name: /Gold Clock: забагато \(2, максимум 1\)/ }).click();
  const cam = await camera(page);
  expect(cam.scale).toBe(2);
  expect(cam.x).toBeLessThan(AREA.x * 16 + 48);
  await expect(page.getByRole('button', { name: 'Прямокутник' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Вибір' })).toHaveAttribute('aria-pressed', 'false');
  await expect(toolbar(page).getByRole('button', { name: 'Gold Clock', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('mouse: the selected item stays selected after every placement', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'mouse variant runs on desktop-chromium');
  await openApp(page);
  const item = toolbar(page).getByRole('button', { name: 'Iridium Sprinkler', exact: true });
  await item.click();
  await zoomToArea(page);
  for (const [tx, ty] of [[AREA.x, AREA.y], [AREA.x + 2, AREA.y + 1], [AREA.x + 4, AREA.y + 3]]) {
    const p = await tileCenter(page, tx, ty);
    await page.mouse.click(p.x, p.y);
  }
  expect(await countOf(page, SPRINKLER)).toBe(3);
  await expect(item).toHaveAttribute('aria-pressed', 'true');
});
