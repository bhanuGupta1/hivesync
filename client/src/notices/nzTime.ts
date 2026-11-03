const NZ = 'Pacific/Auckland';

/** The UTC offset New Zealand uses at `instant`, in minutes (+780 in daylight time, +720 otherwise). */
function nzOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: NZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asIfUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asIfUtc - instant.getTime()) / 60_000);
}

/**
 * A wall-clock time typed in New Zealand ("2026-11-10T06:00" from a datetime-local field) as an
 * ISO instant with its offset, e.g. "2026-11-10T06:00:00+13:00". Spray times are always NZ times,
 * whatever time zone the device is set to.
 */
export function nzLocalToIso(local: string): string {
  const [date, time] = local.split('T');
  const [y, m, d] = date!.split('-').map(Number);
  const [h, min] = time!.split(':').map(Number);
  const wall = Date.UTC(y!, m! - 1, d!, h!, min!);
  // The offset depends on the instant, so take it at the first guess and correct once.
  let offset = nzOffsetMinutes(new Date(wall - 780 * 60_000));
  offset = nzOffsetMinutes(new Date(wall - offset * 60_000));
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date}T${pad(h!)}:${pad(min!)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The New Zealand wall-clock time for an instant, in datetime-local form ("2026-11-10T06:00"). */
export function isoToNzLocal(iso: string): string {
  const instant = new Date(iso);
  const shifted = new Date(instant.getTime() + nzOffsetMinutes(instant) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** "Tue 10 Nov, 6:00 am" in New Zealand time. */
export function formatNzDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: NZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}
