import { expect, test, type Page } from '@playwright/test';

async function checkAccess(page: Page, key: string, reason: string, allowed: boolean) {
  await expect(page.locator('.result strong')).toHaveText(allowed ? 'Allowed' : 'Access denied');
  await expect(page.locator('.result p')).toHaveText(reason);
  await expect(page.locator('.verdict strong')).toHaveText(key);
  await expect(page.locator('.verdict span')).toHaveText(allowed ? 'allowed' : 'denied');
  await page.getByRole('link', { name: 'Test protected route' }).click();
  await expect(page).toHaveURL(allowed ? `/protected/${key}` : `/denied?key=${key}`);
  await expect(page.locator('.navigation')).toHaveText(allowed
    ? 'Allowed. The protected route opened.'
    : `Denied. Redirected to /denied?key=${key}`);
}

for (const [role, grants] of Object.entries({
  Reader: ['Read'],
  Editor: ['Read', 'Edit'],
  Admin: ['Read', 'Edit', 'Delete'],
})) {
  for (const action of ['Read', 'Edit', 'Delete']) {
    test(`${role} / ${action}: view, tree and route agree across grant and block changes`, async ({ page }) => {
      const key = `file.${action.toLowerCase()}`;
      const byRole = grants.includes(action);
      const direct = page.getByRole('switch', { name: action });
      const block = page.getByRole('switch', { name: 'Block user' });
      await page.goto('/');
      await page.getByRole('button', { name: role, exact: true }).click();
      await page.getByRole('button', { name: action, exact: true }).click();
      await expect(page.locator('.chips code')).toHaveText(grants.map(g => `file.${g.toLowerCase()}`));

      await test.step('Role only', async () => {
        await checkAccess(page, key, `${byRole ? 'Role grant' : 'Missing permission'}: ${key}`, byRole);
        await expect(page.locator('.branch span')).toHaveText([
          'allowed', 'denied', byRole ? 'allowed' : 'denied',
          role === 'Admin' ? 'allowed' : 'denied',
          role === 'Admin' ? 'skipped' : byRole ? 'allowed' : 'denied',
        ]);
      });
      await test.step('Add a direct grant', async () => {
        await direct.click();
        await expect(page.locator('.navigation')).toBeEmpty();
        await checkAccess(page, key, `${byRole ? 'Role grant' : 'Direct permission'}: ${key}`, true);
      });
      await test.step('Block overrides both sources and skips the entire any branch', async () => {
        await block.click();
        await checkAccess(page, key, 'The user is blocked.', false);
        await expect(page.locator('.branch code')).toHaveText(['none', 'blocked', 'any']);
        await expect(page.locator('.branch span')).toHaveText(['denied', 'allowed', 'skipped']);
      });
      await test.step('Revoke while blocked, then unblock', async () => {
        await direct.click();
        await checkAccess(page, key, 'The user is blocked.', false);
        await block.click();
        await checkAccess(page, key, `${byRole ? 'Role grant' : 'Missing permission'}: ${key}`, byRole);
      });
    });
  }
}

test('Back rechecks a previous denial after a grant and a protected URL after revocation', async ({ page }) => {
  await page.goto('/protected/file.delete');
  await expect(page).toHaveURL('/denied?key=file.delete');
  const grant = page.getByRole('switch', { name: 'Delete' });
  await grant.click();
  await expect(page).toHaveURL('/');
  await page.goBack();
  await expect(page).toHaveURL('/protected/file.delete');
  await expect(page.locator('.navigation')).toContainText('The protected route opened.');
  await grant.click();
  await expect(page).toHaveURL('/');
  await page.goBack();
  await expect(page).toHaveURL('/denied?key=file.delete');
  await expect(page.locator('.navigation')).toContainText('Denied.');
});

for (const path of ['/protected/unknown', '/denied', '/denied?key=unknown', '/unknown']) {
  test(`invalid bookmark ${path} returns to the playground`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL('/');
    await expect(page.locator('.navigation')).toBeEmpty();
    await expect(page.locator('.result p')).toHaveText('Role grant: file.edit');
  });
}

test('a stale denial bookmark redirects to an allowed route', async ({ page }) => {
  await page.goto('/denied?key=file.read');
  await expect(page).toHaveURL('/protected/file.read');
  await expect(page.getByRole('button', { name: 'Read', pressed: true })).toBeVisible();
});
