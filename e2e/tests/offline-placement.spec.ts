import { expect, test } from '@playwright/test';
import { nzDate, signIn } from './helpers';

test('a beekeeper records hives with no signal, and they sync when signal returns', async ({
  page,
  context,
}) => {
  await signIn(page, 'Aroha Ngata');
  const before = (await (await page.request.get('/api/placements')).json()) as unknown[];

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Hives' }).click();
  await expect(page.getByRole('heading', { name: 'Hives', level: 1 })).toBeVisible();
  // Wait for the service worker, so the app can reopen without signal.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hives', level: 1 })).toBeVisible();

  await page.getByRole('link', { name: /Add placement/ }).click();
  await page.getByLabel('Orchard').selectOption({ index: 1 });
  await page.getByLabel('Block').selectOption({ index: 1 });
  await page.getByLabel('Number of hives').fill('7');
  await page.getByLabel('Remove by').fill(nzDate(30));
  await page.getByRole('button', { name: 'Save placement' }).click();

  await expect(page.getByText('Saved on this phone').first()).toBeVisible();
  await expect(page.getByText(/Offline · 1 change saved on this phone/)).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Everything synced')).toBeVisible();
  await expect
    .poll(async () => {
      const after = (await (await page.request.get('/api/placements')).json()) as {
        hiveCount: number;
      }[];
      return [after.length, after.filter((p) => p.hiveCount === 7).length];
    })
    .toEqual([before.length + 1, 1]);
});
