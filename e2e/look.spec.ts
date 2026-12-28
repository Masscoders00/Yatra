import { expect, test } from '@playwright/test';
import { open, signUp } from './helpers';

test('home search and signed-in pages fit a phone', async ({ browser }) => {
  const page = await open(browser);
  await page.goto('/');
  await page.screenshot({ path: 'test-results/shots/home.png', fullPage: true });
  await page.getByLabel('Where to?').fill('Kaza');
  await page.getByRole('button', { name: 'Find trips' }).click();
  await expect(page).toHaveURL(/\/trips\?q=Kaza/);
  await expect(page.getByLabel('Search')).toHaveValue('Kaza');
  await page.screenshot({ path: 'test-results/shots/explore.png', fullPage: true });
  await signUp(page, 'Phone Person');
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/', '/trips', '/applications', '/profile', '/privacy-centre', '/organizer/apply']) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    if (path === '/' || path === '/profile') await page.screenshot({ path: `test-results/shots/phone${path.replace('/', '-')}.png`, fullPage: true });
  }
});
