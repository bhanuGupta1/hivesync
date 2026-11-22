import type { OrchardDto } from '@hivesync/shared';

const NZ = 'Pacific/Auckland';

/** Today's date in New Zealand as YYYY-MM-DD (placement dates are NZ calendar dates). */
export function todayInNz(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: NZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** "Fri 20 Nov" for a YYYY-MM-DD calendar date, without shifting it through a time zone. */
export function formatDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "2 Nov, 9:41 am" for an instant, in New Zealand time. */
export function formatMoment(iso: string): string {
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: NZ,
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Orchard and block names for a placement, with a fallback before the orchard list has loaded. */
export function placeName(orchards: OrchardDto[] | undefined, orchardId: string, blockId: string) {
  const orchard = orchards?.find((o) => o.id === orchardId);
  const block = orchard?.blocks.find((b) => b.id === blockId);
  return {
    orchard: orchard?.name ?? 'Orchard',
    block: block ? block.code : 'Block',
    blockName: block?.name ?? '',
  };
}
