import { expect, type Page } from '@playwright/test';

/** Signs in as a seeded demo account and finishes first-run onboarding if it appears. */
export async function signIn(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  const start = page.getByRole('button', { name: 'Get started' });
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(start.or(nav)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(nav).toBeVisible();
}

/** A YYYY-MM-DD date `days` from today in New Zealand. */
export function nzDate(days: number) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(
    new Date(Date.now() + days * 86_400_000),
  );
}

/** A datetime-local value `hours` from now, in New Zealand time. */
export function nzDateTime(hours: number) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Pacific/Auckland',
    dateStyle: 'short',
    timeStyle: 'short',
  })
    .format(new Date(Date.now() + hours * 3_600_000))
    .replace(' ', 'T');
}
