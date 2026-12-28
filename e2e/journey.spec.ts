import { expect, test, type Page } from '@playwright/test';
import { login, mailLink, open, signUp } from './helpers';

const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });

test('a trip from organizer sign-up to reviews', async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const [admin, org, asha, bina] = await Promise.all([1, 2, 3, 4].map(() => open(browser, errors)));
  const [, , ashaEmail] = await Promise.all([login(admin!, 'admin@e2e.invalid', 'e2e-admin-password'), signUp(org!, 'Omar Organizer'), signUp(asha!, 'Asha Rao'), signUp(bina!, 'Bina Das')]);
  const title = `Spiti trek ${Date.now()}`;

  await test.step('become an organizer', async () => {
    await org!.getByRole('link', { name: 'Become an organizer' }).click();
    await org!.getByLabel('Business or organizer name').fill('Omar Treks');
    await org!.getByLabel('About you and the trips you run').fill('We have run small mountain treks for ten years.');
    await org!.getByLabel('Contact phone').fill('+91 98765 43210');
    await org!.getByRole('button', { name: 'Submit application' }).click();
    await expect(org!.getByText('Pending')).toBeVisible();
    await admin!.goto('/admin');
    await admin!.getByRole('listitem').filter({ hasText: 'Omar Treks' }).getByRole('button', { name: 'Approve' }).click();
    await expect(admin!.getByText('Omar Treks')).toHaveCount(0);
  });

  await test.step('create, approve and find a trip', async () => {
    await org!.goto('/organizer/trips/new');
    const fill = (l: string, v: string) => org!.getByLabel(l, { exact: true }).fill(v);
    await fill('Title', title);
    await fill('Short summary', 'Five days in the high desert.');
    await fill('Description', 'Walk between old monasteries with a small group.');
    await fill('Category (e.g. trek, culture)', 'trek');
    await fill('Destination', 'Kaza');
    await fill('State', 'Himachal Pradesh');
    await fill('Latitude', '32.22');
    await fill('Longitude', '78.07');
    await fill('Departure city', 'Delhi');
    await fill('Price per traveller (₹)', '15000');
    await fill('Start date', '2027-06-10');
    await fill('End date', '2027-06-14');
    await fill('Apply by', '2027-06-01T18:00');
    await fill('Min group', '1');
    await fill('Max group', '1');
    await fill('Included', 'Stay and meals');
    await fill('Not included', 'Flights');
    await org!.getByRole('button', { name: 'Add a question' }).click();
    await org!.getByLabel('Question 1', { exact: true }).fill('Have you trekked above 3500 m?');
    await org!.getByLabel('Answer required').check();
    await shot(org!, 'trip-form');
    await org!.getByRole('button', { name: 'Save' }).click();
    const card = org!.getByRole('listitem').filter({ hasText: title });
    // Editing one field must not lose the others.
    await card.getByRole('button', { name: 'Edit' }).click();
    await expect(org!.getByLabel('Question 1', { exact: true })).toHaveValue('Have you trekked above 3500 m?');
    await fill('Short summary', 'Five easy days in the high desert.');
    await org!.getByRole('button', { name: 'Save' }).click();
    await card.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(card.getByText('Pending approval')).toBeVisible();
    await admin!.goto('/admin');
    await admin!.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Approve' }).click();
    await expect(admin!.getByText(title)).toHaveCount(0);
  });

  await test.step('the organizer adds a photo to the published trip', async () => {
    await org!.goto('/organizer/trips');
    await org!.getByRole('link', { name: title }).click();
    // Drawn in the browser, so the test needs no picture file.
    const jpeg = await org!.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1600;
      c.height = 1200;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2f6b4f';
      g.fillRect(0, 0, 1600, 1200);
      g.fillStyle = '#eba21f';
      g.fillRect(0, 700, 1600, 500);
      return c.toDataURL('image/jpeg').split(',')[1]!;
    });
    await org!.getByLabel('Add a trip photo').setInputFiles({ name: 'trip.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
    await expect(org!.getByRole('img', { name: title })).toBeVisible();
  });

  await test.step('two travellers apply', async () => {
    for (const p of [asha!, bina!]) {
      await p.getByRole('banner').getByRole('link', { name: 'Explore trips' }).click();
      await p.getByLabel('Search').fill(title);
      await p.getByLabel('Search').press('Enter');
      await p.getByRole('link', { name: new RegExp(title) }).click();
      await p.getByLabel(/Have you trekked/).fill('Yes, twice');
      await p.getByRole('checkbox').check();
      await p.getByRole('button', { name: 'Submit application' }).click();
      await expect(p.getByText('Application submitted.')).toBeVisible();
    }
    await shot(asha!, 'trip-detail');

    // Explore: the photo card, the heart, and the filter panel.
    const tripPage = asha!.url();
    await asha!.goto('/trips');
    const card = asha!.getByRole('article').filter({ hasText: title });
    await expect(card.locator('img')).toHaveJSProperty('naturalWidth', 1200);
    const heart = card.getByRole('button', { name: `Save ${title}` });
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await shot(asha!, 'explore-cards');
    await asha!.getByRole('button', { name: 'Filters' }).click();
    await asha!.getByLabel('Saved trips only').check();
    await shot(asha!, 'explore-filters');
    await asha!.getByRole('button', { name: 'Apply filters' }).click();
    await expect(card).toBeVisible();
    await expect(asha!.getByRole('button', { name: /Filters\s*1/ })).toBeVisible();
    await asha!.setViewportSize({ width: 360, height: 740 });
    expect(await asha!.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await shot(asha!, 'explore-phone');
    await asha!.setViewportSize({ width: 1280, height: 720 });
    await asha!.goto(tripPage);
    await bina!.goto('/');
    await expect(bina!.getByRole('article').filter({ hasText: title }).getByText('Applied')).toBeVisible();
    await shot(bina!, 'home-trips');
    // The same trip, shown as a Voyager Pro trip to someone on the free plan.
    await org!.route('**/api/v1/trips?*', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, items: body.items.map((x: object) => ({ ...x, minTier: 'voyager' })) } });
    });
    await org!.goto('/');
    const locked = org!.getByRole('article').filter({ hasText: title });
    await expect(locked.getByText('Voyager Pro only')).toBeVisible();
    await shot(org!, 'home-locked');
    await locked.getByRole('link', { name: 'Unlock (₹2,000)' }).click();
    await expect(org!).toHaveURL(/\/memberships$/);
    await org!.unroute('**/api/v1/trips?*');
    await asha!.reload();
    await expect(asha!.getByText('You have applied for this trip.')).toBeVisible();
  });

  const orgCard = () => org!.getByRole('listitem').filter({ hasText: title });
  await test.step('select, hold and confirm the only seat', async () => {
    await org!.goto('/organizer/trips');
    await orgCard().getByRole('button', { name: 'Applicants' }).click();
    const row = (n: string) => org!.getByRole('listitem').filter({ hasText: n }).first();
    await expect(row('Asha Rao').getByText('Yes, twice')).toBeVisible();
    await shot(org!, 'applicants');
    await row('Asha Rao').getByRole('button', { name: /^Select/ }).click();
    await expect(org!.getByText('Seat held')).toBeVisible();
    await row('Bina Das').getByRole('button', { name: /^Select/ }).click();
    await expect(org!.getByText('No seats are available')).toBeVisible();
    // The emailed link works even when signed out: sign in, then land on the right page.
    const signedOut = await open(browser, errors);
    await signedOut.goto(await mailLink(ashaEmail!, /selected/));
    await signedOut.getByLabel('Email').fill(ashaEmail!);
    await signedOut.getByLabel('Password').fill('e2e-user-password');
    await signedOut.getByRole('button', { name: 'Sign in' }).click();
    await signedOut.getByRole('button', { name: 'Confirm my seat' }).click();
    await expect(signedOut.getByText('Your seat is confirmed')).toBeVisible();
    await signedOut.context().close();
  });

  await test.step('trip space: itinerary, chat, safety', async () => {
    await org!.goto('/organizer/trips');
    await orgCard().getByRole('button', { name: 'Trip space' }).click();
    await org!.getByRole('button', { name: 'Create itinerary' }).click();
    await org!.getByLabel('Title').fill('Drive to Kaza');
    await org!.getByLabel('Details').fill('Leave at 6 am.');
    await org!.getByRole('button', { name: 'Save' }).click();
    await expect(org!.getByText('Day 1: Drive to Kaza')).toBeVisible();
    await asha!.goto('/applications');
    await asha!.getByRole('button', { name: 'Trip space' }).click();
    await expect(asha!.getByText('Day 1: Drive to Kaza')).toBeVisible();
    for (const p of [org!, asha!]) await p.getByRole('button', { name: 'Chat' }).click();
    await asha!.getByLabel('Write a message').fill('Hello everyone');
    await asha!.getByRole('button', { name: 'Send' }).click();
    await expect(org!.getByText('Hello everyone')).toBeVisible();
    await org!.getByLabel('Write a message').fill('Welcome Asha');
    await org!.getByRole('button', { name: 'Send' }).click();
    await expect(asha!.getByText('Welcome Asha')).toBeVisible();
    await shot(asha!, 'chat');
    await asha!.getByRole('button', { name: 'Safety' }).click();
    await asha!.getByLabel(/What happened/).fill('The vehicle had no working seat belts.');
    await asha!.getByRole('button', { name: 'Send report' }).click();
    await expect(asha!.getByText('Your report was sent.')).toBeVisible();
    await admin!.goto('/moderation');
    await admin!.getByRole('button', { name: /Safety/ }).first().click();
    await admin!.getByLabel('Note', { exact: true }).fill('We are contacting the organizer.');
    await admin!.getByLabel('Change status').selectOption('in_review');
    await admin!.getByLabel('Share this note with the reporter').check();
    await admin!.getByRole('button', { name: 'Save' }).click();
    await expect(admin!.getByText('shared with reporter')).toBeVisible();
    await shot(admin!, 'moderation');
    await asha!.reload();
    await expect(asha!.getByText('We are contacting the organizer.')).toBeVisible();
    await shot(asha!, 'safety');
  });

  await test.step('run the trip and review it', async () => {
    await org!.goto('/organizer/trips');
    await orgCard().getByRole('button', { name: 'Close applications' }).click();
    await orgCard().getByRole('button', { name: 'Confirm trip is going ahead' }).click();
    await expect(orgCard().getByText('Confirmed', { exact: true })).toBeVisible();
    await shot(org!, 'organizer-trips');
    await fetch('http://127.0.0.1:4101/progress?now=2027-06-20T00:00:00Z');
    await asha!.goto('/applications');
    await asha!.getByRole('button', { name: 'Trip space' }).click();
    await asha!.getByRole('button', { name: 'Reviews' }).click();
    await asha!.getByLabel('Rating').selectOption('5');
    await asha!.getByLabel('Comment').fill('Superbly organized');
    await asha!.getByRole('button', { name: 'Submit review' }).click();
    await expect(asha!.getByText('5 stars: Superbly organized')).toBeVisible();
    await org!.goto('/organizer/trips');
    await orgCard().getByRole('button', { name: 'Trip space' }).click();
    await org!.getByRole('button', { name: 'Reviews' }).click();
    await expect(org!.getByText('Superbly organized')).toBeVisible();
  });
  expect(errors).toEqual([]);
});
