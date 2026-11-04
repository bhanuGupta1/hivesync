import { expect, test, type Page } from '@playwright/test';
import { nzDateTime, signIn } from './helpers';

async function draftNotice(page: Page, startsInHours: number) {
  await page.goto('/notices/new');
  await page.getByLabel('Orchard').selectOption({ label: 'Number 3 Road' });
  await page.getByLabel('Block being sprayed').selectOption({ index: 1 });
  await page
    .getByLabel('Pollination business to tell')
    .selectOption({ label: 'Kauri Pollination Ltd' });
  await page.getByLabel('Product').fill('Movento 100SC');
  await page.getByLabel('Spraying starts').fill(nzDateTime(startsInHours));
  await page.getByLabel('Spraying finishes').fill(nzDateTime(startsInHours + 3));
  await page.getByLabel('Bee precautions').fill('Do not apply while bees are foraging.');
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Draft, not sent')).toBeVisible();
}

test('a manager sends a spray notice and the beekeeper acknowledges it', async ({ browser }) => {
  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, 'Grant Mitchell');
  await draftNotice(manager, 48);
  await manager.getByRole('button', { name: 'Send to beekeepers' }).click();
  await expect(manager.getByText('Not acknowledged yet')).toBeVisible();
  const noticeUrl = manager.url();

  const beekeeper = await (await browser.newContext()).newPage();
  await signIn(beekeeper, 'Aroha Ngata');
  await beekeeper.goto(noticeUrl.replace(/^https?:\/\/[^/]+/, ''));
  await expect(beekeeper.getByText('Movento 100SC')).toBeVisible();
  await beekeeper.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(beekeeper.getByText(/Acknowledged by Aroha Ngata/)).toBeVisible();

  await manager.reload();
  await expect(manager.getByText(/Acknowledged by Aroha Ngata/)).toBeVisible();
});

test('the server refuses to send a notice with less than 24 hours warning', async ({ page }) => {
  await signIn(page, 'Grant Mitchell');
  await draftNotice(page, 3);
  await page.getByRole('button', { name: 'Send to beekeepers' }).click();
  await expect(page.getByRole('alert')).toContainText('24 hours');
  await expect(page.getByText('Draft, not sent')).toBeVisible();
});
