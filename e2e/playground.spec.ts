import { expect, test } from '@playwright/test';

test('validation locks both controls while pending and can retry after failure', async ({ page }) => {
  await page.goto('/');
  const validate = page.getByRole('button', { name: 'Validate' });
  const fail = page.getByRole('button', { name: 'Fail request' });
  const state = page.locator('output');
  await expect(state).toHaveText('Validation: idle');
  for (const [button, result] of [[fail, 'error: validation'], [validate, 'allowed']] as const) {
    await button.click();
    await expect(state).toHaveText('Validation: loading');
    await expect(validate).toBeDisabled();
    await expect(fail).toBeDisabled();
    await expect(state).toHaveText(`Validation: ${result}`);
    await expect(validate).toBeEnabled();
    await expect(fail).toBeEnabled();
  }
});

test('reset cancels pending validation and restores the default session', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?role=ADMIN&grant=file.delete&grant=blocked&key=file.delete');
  await page.getByRole('textbox').fill('"blocked"');
  await page.getByRole('link', { name: 'Test protected route' }).click();
  await expect(page).toHaveURL('/denied?key=file.delete');
  await page.getByRole('button', { name: 'Fail request' }).click();
  await expect(page.locator('output')).toHaveText('Validation: loading');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page).toHaveURL('/');
  await page.clock.runFor(1000);
  await expect(page.locator('output')).toHaveText('Validation: idle');
  await expect(page.getByRole('switch', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Editor', pressed: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue('');
  await expect(page.locator('.verdict strong')).toHaveText('file.edit');
  await expect(page.locator('.result p')).toHaveText('Role grant: file.edit');
  await expect(page.locator('.navigation')).toBeEmpty();
});

test('copy uses the selected action and sharing restores all grants and escaped JSON', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Reader' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  expect(await clipboard()).toContain("{ any: [{ role: 'ADMIN' }, 'file.delete'] }");
  await page.getByRole('switch', { name: 'Delete' }).click();
  await page.getByRole('switch', { name: 'Block user' }).click();
  const rule = '{"any":["a+b & #é","file.delete"]}';
  await page.getByRole('textbox').fill(rule);
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('button', { name: 'Copied link' })).toBeVisible();
  const url = new URL(await clipboard());
  expect(url.origin).toBe(new URL(page.url()).origin);
  expect(url.searchParams.getAll('grant').sort()).toEqual(['blocked', 'file.delete']);
  await page.goto(url.href);
  await expect(page.getByRole('button', { name: 'Reader', pressed: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete', pressed: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue(rule);
  await expect(page.locator('.verdict span')).toHaveText('allowed');
  await expect(page.locator('.result p')).toHaveText('The user is blocked.');
  await page.getByRole('switch', { name: 'Block user' }).click();
  await expect(page.locator('.result p')).toHaveText('Direct permission: file.delete');
});

test('clipboard denial offers manual copy and a shareable address', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByText('Clipboard unavailable.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page).toHaveURL('/?key=file.edit&role=EDITOR');
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await page.getByRole('button', { name: 'Copy guide' }).click();
  await expect(page.getByRole('status')).toHaveText('Select the text to copy it.');
});

test('theme follows the system initially and keeps the user choice across navigation', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await page.getByRole('button', { name: 'Light mode' }).click();
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.locator('article h1')).toHaveText('Public API');
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
});
