import { describe, expect, it } from 'vitest';
import {
  noticeCreateSchema,
  noticeUpdateSchema,
  placementCreateSchema,
  placementDateProblems,
  placementUpdateSchema,
  pushSubscriptionSchema,
} from './index.js';

const orchardId = '64b7f0c2a1b2c3d4e5f60718';
const blockId = '64b7f0c2a1b2c3d4e5f60719';

describe('placementCreateSchema', () => {
  const valid = {
    orchardId,
    blockId,
    hiveCount: 12,
    placedOn: '2026-10-12',
    removeBy: '2026-11-02',
  };

  it('accepts a complete placement', () => {
    expect(placementCreateSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a remove-by date before the placed date', () => {
    const result = placementCreateSchema.safeParse({ ...valid, removeBy: '2026-10-01' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['removeBy']);
  });

  it.each([0, -3, 2.5, 501])('rejects hive count %s', (hiveCount) => {
    expect(placementCreateSchema.safeParse({ ...valid, hiveCount }).success).toBe(false);
  });

  it('rejects unknown fields so clients cannot set server-owned data', () => {
    expect(placementCreateSchema.safeParse({ ...valid, version: 9 }).success).toBe(false);
  });

  it('rejects malformed ids and dates', () => {
    expect(placementCreateSchema.safeParse({ ...valid, orchardId: { $ne: null } }).success).toBe(
      false,
    );
    expect(placementCreateSchema.safeParse({ ...valid, placedOn: '12/10/2026' }).success).toBe(
      false,
    );
  });
});

describe('placementUpdateSchema', () => {
  it('requires baseVersion', () => {
    expect(placementUpdateSchema.safeParse({ hiveCount: 4 }).success).toBe(false);
    expect(placementUpdateSchema.safeParse({ baseVersion: 2, hiveCount: 4 }).success).toBe(true);
  });

  it('allows clearing the collected date', () => {
    expect(placementUpdateSchema.safeParse({ baseVersion: 1, collectedOn: null }).success).toBe(
      true,
    );
  });
});

describe('placementDateProblems', () => {
  it('reports collected dates before placement', () => {
    expect(
      placementDateProblems({
        placedOn: '2026-10-10',
        removeBy: '2026-10-20',
        collectedOn: '2026-10-09',
      }),
    ).toEqual([
      { path: 'collectedOn', message: 'Collected date cannot be before the placed date' },
    ]);
  });

  it('returns nothing for consistent dates', () => {
    expect(placementDateProblems({ placedOn: '2026-10-10', removeBy: '2026-10-10' })).toEqual([]);
  });
});

describe('notice schemas', () => {
  const valid = {
    orchardId,
    recipientBusinessId: '64b7f0c2a1b2c3d4e5f6071a',
    blockId,
    product: 'Spirotetramat 100 SC',
    plannedStart: '2026-10-20T06:00:00+13:00',
    plannedEnd: '2026-10-20T09:00:00+13:00',
    beePrecautions: 'Do not apply while bees are foraging.',
  };

  it('accepts a complete draft', () => {
    expect(noticeCreateSchema.safeParse(valid).success).toBe(true);
  });

  it('requires the finish after the start', () => {
    const result = noticeCreateSchema.safeParse({ ...valid, plannedEnd: valid.plannedStart });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['plannedEnd']);
  });

  it('requires an explicit UTC offset on times', () => {
    expect(
      noticeCreateSchema.safeParse({ ...valid, plannedStart: '2026-10-20T06:00:00' }).success,
    ).toBe(false);
  });

  it('checks start/finish order on partial updates only when both are present', () => {
    expect(
      noticeUpdateSchema.safeParse({ baseVersion: 0, plannedEnd: valid.plannedEnd }).success,
    ).toBe(true);
    expect(
      noticeUpdateSchema.safeParse({
        baseVersion: 0,
        plannedStart: valid.plannedEnd,
        plannedEnd: valid.plannedStart,
      }).success,
    ).toBe(false);
  });
});

describe('pushSubscriptionSchema', () => {
  it('refuses keys that could not encrypt a message', () => {
    const endpoint = 'https://fcm.googleapis.com/x';
    const ok = {
      p256dh:
        'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      auth: 'AAAAAAAAAAAAAAAAAAAAAA',
    };
    expect(pushSubscriptionSchema.safeParse({ endpoint, keys: ok }).success).toBe(true);
    for (const keys of [
      { ...ok, p256dh: 'short' },
      { ...ok, p256dh: 'C' + ok.p256dh.slice(1) },
      { ...ok, auth: 'not a secret' },
    ]) {
      expect(pushSubscriptionSchema.safeParse({ endpoint, keys }).success).toBe(false);
    }
  });

  it('only accepts HTTPS endpoints', () => {
    const keys = {
      p256dh:
        'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      auth: 'AAAAAAAAAAAAAAAAAAAAAA',
    };
    expect(
      pushSubscriptionSchema.safeParse({ endpoint: 'https://fcm.googleapis.com/x', keys }).success,
    ).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ endpoint: 'http://evil.test/x', keys }).success).toBe(
      false,
    );
  });
});
