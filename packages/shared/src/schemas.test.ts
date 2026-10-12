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
  const valid = { orchardId, blockId, hiveCount: 12, placedOn: '2026-10-12', removeBy: '2026-11-02' };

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
    expect(placementCreateSchema.safeParse({ ...valid, orchardId: { $ne: null } }).success).toBe(false);
    expect(placementCreateSchema.safeParse({ ...valid, placedOn: '12/10/2026' }).success).toBe(false);
  });
});

describe('placementUpdateSchema', () => {
  it('requires baseVersion', () => {
    expect(placementUpdateSchema.safeParse({ hiveCount: 4 }).success).toBe(false);
    expect(placementUpdateSchema.safeParse({ baseVersion: 2, hiveCount: 4 }).success).toBe(true);
  });

  it('allows clearing the collected date', () => {
    expect(placementUpdateSchema.safeParse({ baseVersion: 1, collectedOn: null }).success).toBe(true);
  });
});

describe('placementDateProblems', () => {
  it('reports collected dates before placement', () => {
    expect(
