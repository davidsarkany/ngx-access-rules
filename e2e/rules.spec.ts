import { expect, test } from '@playwright/test';

for (const [name, json] of Object.entries({
  'malformed JSON': '{"any":',
  'blank name': '"   "',
  'bare array': '["file.edit"]',
  'empty group': '{"none":[]}',
  'multiple operators': '{"role":"EDITOR","not":"blocked"}',
  'unknown operator under negation': '{"not":{"unknown":"file.read"}}',
  'invalid skipped branch': '{"any":["file.edit",{"all":[]}]}',
  'null rule': 'null',
})) {
  test(`rejects ${name} and recovers when cleared`, async ({ page }) => {
    await page.goto('/');
    const input = page.getByRole('textbox', { name: 'Custom rule' });
    await expect(page.locator('.branch')).toHaveCount(5);
    await input.fill(json);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.verdict span')).toHaveText('error');
    await expect(page.getByText('Invalid rule.', { exact: false })).toBeVisible();
    await expect(page.locator('.branch')).toHaveCount(0);
    await input.clear();
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('.verdict strong')).toHaveText('file.edit');
    await expect(page.locator('.verdict span')).toHaveText('allowed');
    await expect(page.locator('.branch')).toHaveCount(5);
  });
}

test('a custom rule reacts to role changes independently of the selected action and guard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox').fill(JSON.stringify({
    all: [{ role: 'EDITOR' }, { not: 'file.delete' }, { none: ['blocked', 'EDITOR'] }],
  }));
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.verdict span')).toHaveText('allowed');
  await expect(page.locator('.branch code')).toHaveText([
    'role: EDITOR', 'not', 'file.delete', 'none', 'blocked', 'EDITOR',
  ]);
  await expect(page.locator('.branch span')).toHaveText([
    'allowed', 'allowed', 'denied', 'allowed', 'denied', 'denied',
  ]);
  await page.getByRole('link', { name: 'Test protected route' }).click();
  await expect(page).toHaveURL('/denied?key=file.delete');
  await page.getByRole('button', { name: 'Admin' }).click();
  await expect(page.locator('.verdict span')).toHaveText('denied');
  await expect(page.locator('.branch span')).toHaveText(['denied', 'skipped', 'skipped']);
  await expect(page.locator('.result p')).toHaveText('Role grant: file.delete');
  await page.getByRole('link', { name: 'Test protected route' }).click();
  await expect(page).toHaveURL('/protected/file.delete');
});

test('unknown shared parameters cannot introduce new permissions or roles', async ({ page }) => {
  await page.goto('/?role=ROOT&key=secret&grant=secret&grant=file.read');
  await expect(page.getByRole('button', { name: 'Editor', pressed: true })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Read' })).toBeChecked();
  await expect(page.locator('.verdict strong')).toHaveText('file.edit');
  await page.getByRole('textbox').fill('{"any":["secret",{"role":"ROOT"},"FILE.READ",{"role":"editor"}]}');
  await expect(page.locator('.branch span')).toHaveText(['denied', 'denied', 'denied', 'denied']);
});
