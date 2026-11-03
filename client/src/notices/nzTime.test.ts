import { describe, expect, it } from 'vitest';
import { isoToNzLocal, nzLocalToIso } from './nzTime';

describe('New Zealand spray times', () => {
  it('uses +13:00 during daylight time and +12:00 outside it', () => {
    expect(nzLocalToIso('2026-11-10T06:00')).toBe('2026-11-10T06:00:00+13:00');
    expect(nzLocalToIso('2026-06-10T06:00')).toBe('2026-06-10T06:00:00+12:00');
  });

  it('gets the offset right on the days the clocks change', () => {
    // Daylight time starts 27 Sep 2026 at 2:00 am and ends 5 Apr 2026 at 3:00 am.
    expect(nzLocalToIso('2026-09-27T04:00')).toBe('2026-09-27T04:00:00+13:00');
    expect(nzLocalToIso('2026-09-27T01:00')).toBe('2026-09-27T01:00:00+12:00');
    expect(nzLocalToIso('2026-04-05T04:00')).toBe('2026-04-05T04:00:00+12:00');
  });

  it('round-trips an instant back to the NZ wall-clock time', () => {
    expect(isoToNzLocal('2026-11-09T17:00:00.000Z')).toBe('2026-11-10T06:00');
    expect(isoToNzLocal(nzLocalToIso('2026-06-10T06:30'))).toBe('2026-06-10T06:30');
  });
});
