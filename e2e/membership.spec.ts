import { expect, test } from '@playwright/test';
import { login, open, signUp } from './helpers';

test('ask for an upgrade, get approved, see the new plan', async ({ browser }) => {
  const errors: string[] = [];
  const page = await open(browser, errors);
  await page.goto('/memberships');
  await page.screenshot({ path: 'test-results/shots/plans.png', fullPage: true });
  const email = await signUp(page, 'Meera Member');
  await expect(page.getByRole('banner').getByText('Free member')).toBeVisible();
  await page.getByRole('link', { name: 'Memberships' }).first().click();
  await page.getByRole('button', { name: 'Upgrade to Explorer' }).click();
  await expect(page.getByText('Request received.')).toBeVisible();
  const admin = await open(browser, errors);
  await login(admin, 'admin@e2e.invalid', 'e2e-admin-password');
  await admin.goto('/admin');
  const row = admin.getByRole('listitem').filter({ hasText: email });
  await expect(row).toContainText('₹1,000');
  await row.getByRole('button', { name: 'Payment received, activate' }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/Active until/)).toBeVisible();
  await expect(page.getByRole('banner').getByText('Explorer member')).toBeVisible();
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
