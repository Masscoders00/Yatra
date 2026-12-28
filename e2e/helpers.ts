import { expect, type Browser, type Page } from '@playwright/test';

export const PASSWORD = 'e2e-user-password';
interface Mail { to: string; subject: string; text: string }

/** Waits for an email whose subject matches and returns the link in it, as a path. */
export async function mailLink(to: string, subject: RegExp): Promise<string> {
  let link = '';
  await expect.poll(async () => {
    const mails = (await (await fetch(`http://127.0.0.1:4101/mail?to=${encodeURIComponent(to)}`)).json()) as Mail[];
    const m = mails.findLast((x) => subject.test(x.subject));
    const url = m && /https?:\/\/\S+/.exec(m.text)?.[0];
    link = url ? new URL(url).pathname + new URL(url).search : '';
    return link;
  }, { timeout: 30_000 }).not.toBe('');
  return link;
}

/** Waits for the newest sign-in code sent after `seen` earlier ones. */
export async function mailCode(to: string, seen = 0): Promise<string> {
  let code = '';
  await expect.poll(async () => {
    const mails = (await (await fetch(`http://127.0.0.1:4101/mail?to=${encodeURIComponent(to)}`)).json()) as Mail[];
    const codes = mails.flatMap((m) => /Your code is (\d{6})/.exec(m.text)?.[1] ?? []);
    code = codes[seen] ?? '';
    return code;
  }, { timeout: 30_000 }).not.toBe('');
  return code;
}

/** New browser window that fails the test on uncaught page errors. */
export async function open(browser: Browser, errors: string[] = []): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}

export async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** Registers through the form, follows the emailed link and signs in. */
export async function signUp(page: Page, name: string): Promise<string> {
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}.${Date.now()}@e2e.invalid`;
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  await page.goto(await mailLink(email, /Verify/));
  await expect(page.getByText('Your email is verified.')).toBeVisible();
  await login(page, email);
  return email;
}
