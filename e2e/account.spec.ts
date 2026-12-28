import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PASSWORD, login, mailCode, mailLink, open, signUp } from './helpers';

test('profile, privacy choices, export, deletion and changing your mind', async ({ browser }) => {
  const errors: string[] = [];
  const page = await open(browser, errors);
  const email = await signUp(page, 'Priya Privacy');
  await page.getByRole('link', { name: 'Profile' }).click();
  await page.getByLabel('Home city').fill('Pune');
  await page.getByLabel('Interests').fill('food, trekking');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Home city')).toHaveValue('Pune');

  await page.getByRole('link', { name: 'Privacy centre' }).click();
  const box = page.getByLabel('Email me reminders before my trips');
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(box).toBeEnabled();
  await page.reload();
  await expect(box).not.toBeChecked();
  await page.screenshot({ path: 'test-results/shots/privacy.png', fullPage: true });
  await page.getByRole('button', { name: 'Request a copy' }).click();
  const download = page.waitForEvent('download', { timeout: 100_000 });
  await page.getByRole('button', { name: 'Download' }).click({ timeout: 90_000 });
  expect(readFileSync(await (await download).path(), 'utf8')).toContain(email);

  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByLabel('Enter your password').fill('not-my-password');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('That password is not correct')).toBeVisible();
  await page.getByLabel('Enter your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('Your account will be deleted', { exact: true })).toBeVisible();
  await page.goto(await mailLink(email, /will be deleted/));
  await page.getByRole('button', { name: 'Keep my account' }).click();
  await expect(page.getByText('Your account has been kept.')).toBeVisible();
  await login(page, email);
  expect(errors).toEqual([]);
});

test('forgotten password', async ({ browser }) => {
  const page = await open(browser);
  const email = await signUp(page, 'Farah Forgetful');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByText('a reset link is on its way')).toBeVisible();
  await page.goto(await mailLink(email, /Reset/));
  await page.getByLabel('New password').fill('a-completely-new-one');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Your password was changed.')).toBeVisible();
  await login(page, email, 'a-completely-new-one');
});

test('two-step sign-in', async ({ browser }) => {
  const page = await open(browser);
  const email = await signUp(page, 'Tara Twostep');
  await page.getByRole('link', { name: 'Privacy centre' }).click();
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByLabel('Code from the email').fill(await mailCode(email));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Two-step sign-in is on.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const code = await mailCode(email, 1);
  await page.getByLabel('Code from the email').fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('That code is not correct')).toBeVisible();
  await page.getByLabel('Code from the email').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('public pages work on a phone, in both languages', async ({ browser }) => {
  const errors: string[] = [];
  const page = await open(browser, errors);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/', '/trips', '/login', '/register', '/terms', '/privacy', '/forgot-password', '/no-such-page']) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await page.goto('/');
  await page.screenshot({ path: 'test-results/shots/phone-home.png' });
  await page.getByRole('button', { name: 'हिंदी' }).click();
  await expect(page.getByRole('link', { name: 'उपयोग की शर्तें' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  // Private pages send visitors to sign in.
  await page.goto('/privacy-centre');
  await expect(page).toHaveURL(/\/login/);
  expect(errors).toEqual([]);
});
