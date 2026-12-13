import { expect, test } from '@playwright/test';

test('all main guides open with the matching article and Markdown source', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const [label, slug, heading] of [
    ['Getting started', 'GETTING_STARTED', 'Getting started'],
    ['API', 'API', 'Public API'],
    ['Examples', 'RECIPES', 'Integration examples'],
    ['Migration', 'MIGRATION', 'Migrate from'],
    ['AI guide', 'AI_GUIDE', 'AI coding guide'],
  ]) {
    const link = nav.getByRole('link', { name: label, exact: true });
    await link.click();
    await expect(page).toHaveURL(`/docs/${slug}`);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('article h1')).toContainText(heading);
    await expect(page.getByRole('link', { name: 'Markdown', exact: true })).toHaveAttribute('href', `${slug}.md`);
    const source = await page.request.get(`/${slug}.md`);
    expect(source.ok()).toBe(true);
    expect(await source.text()).toContain(`# ${heading}`);
  }
  await nav.getByRole('link', { name: 'Playground' }).click();
  await expect(page.locator('h1')).toHaveText('Permission playground');
});

test('article links and browser history keep the playground state', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Admin' }).click();
  await page.getByRole('switch', { name: 'Block user' }).click();
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await page.locator('article').getByRole('link', { name: 'migration guide' }).click();
  await expect(page).toHaveURL('/docs/MIGRATION');
  await expect(page.locator('article h1')).toContainText('Migrate from');
  await page.goBack();
  await expect(page.locator('article h1')).toHaveText('Public API');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Admin', pressed: true })).toBeVisible();
  await expect(page.locator('.result p')).toHaveText('The user is blocked.');
});

test('a missing guide and empty search results can be recovered from the sidebar', async ({ page }) => {
  await page.goto('/docs/UNKNOWN');
  await expect(page.getByText('Guide not found.')).toBeVisible();
  const search = page.getByRole('searchbox');
  await search.fill('no-such-guide-98424');
  await expect(page.getByText('No matching guides.', { exact: false })).toBeVisible();
  await search.fill('  pUbLiC aPi  ');
  await page.locator('aside').getByRole('link', { name: 'Public API', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator('article h1')).toHaveText('Public API');
});

test('a failed index fetch shows a retry message and reload recovers', async ({ page }) => {
  await page.route('**/guide-index.json', route => route.abort(), { times: 1 });
  await page.goto('/docs/API');
  await expect(page.locator('app-guides section')).toHaveText('Documentation unavailable. Refresh to retry.');
  await page.reload();
  await expect(page.locator('article h1')).toHaveText('Public API');
  await expect(page.getByRole('button', { name: 'Open in StackBlitz' })).toBeEnabled();
});

test('missing StackBlitz assets disable the example but leave the article readable', async ({ page }) => {
  await page.route('**/stackblitz.json', route => route.abort());
  await page.goto('/docs/API');
  await expect(page.getByRole('status')).toHaveText('StackBlitz example unavailable.');
  await expect(page.getByRole('button', { name: 'Open in StackBlitz' })).toBeDisabled();
  await expect(page.locator('article h1')).toHaveText('Public API');
});

test('mobile search closes on Escape and returns keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/docs/API');
  await expect(page.locator('article h1')).toHaveText('Public API');
  const search = page.getByRole('searchbox');
  await search.fill('directives');
  await expect(page.getByRole('link', { name: 'View directives' })).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Browse guides' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'View directives' })).toBeHidden();
  await expect(page.locator('article h1')).toBeInViewport();
});
