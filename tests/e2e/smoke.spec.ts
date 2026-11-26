import { test, expect } from '@playwright/test';

test('page loads', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Stardew Farm Planner');
  await expect(page.getByRole('toolbar', { name: 'Інструменти' })).toBeVisible();
  await expect(page.locator('canvas[data-scene]')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
});
