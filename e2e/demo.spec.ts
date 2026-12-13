import { test, expect } from '@playwright/test';

test('direct URL and protected view follow the same policy', async ({ page }) => {
  await page.goto('/protected/file.delete');
  await expect(page).toHaveURL(/denied\?key=file.delete/);
  await expect(page.getByText('Access denied')).toBeVisible();
  await page.getByRole('switch', { name: 'Delete' }).click();
  await page.getByText('Test protected route').click();
  await expect(page).toHaveURL(/protected\/file.delete/);
  await page.getByRole('switch', { name: 'Block user' }).click();
  await expect(page.getByText('Access denied')).toBeVisible();
});

test('shared rule, keyboard controls, responsive layout and async failure', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Admin' }).press('Enter');
  await page.getByRole('textbox').fill('{"any":[{"role":"ADMIN"},"missing"]}');
  await expect(page.getByText('skipped')).toBeVisible();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Copied link')).toBeVisible();
  await page.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(page.getByText('skipped')).toBeVisible();
  await page.getByText('Fail request').click();
  await expect(page.getByText('Validation: error: validation')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('documentation search and code copy', async ({ page }) => {
  await page.goto('/docs/API');
  await page.getByRole('searchbox').fill('AlexKhymenko');
  await page.locator('aside a[href$="/MIGRATION"]').click();
  await expect(page.locator('article h1')).toContainText('Migrate');
  await page.getByText('Copy code').first().click();
  await expect(page.getByText('Copied.', { exact: true })).toBeVisible();
});

test('mobile navigation returns focus and opens a guide without covering the article', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Menu' });
  await menu.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.locator('article h1')).toBeInViewport();
  await page.getByRole('button', { name: 'Browse guides' }).click();
  await page.getByRole('link', { name: 'View directives' }).click();
  await expect(page.locator('article h1')).toHaveText('View directives');
  await expect(page.locator('article h1')).toBeInViewport();
});
