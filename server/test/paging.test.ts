import { MAX_NOTICES_LISTED, MAX_PLACEMENTS_LISTED } from '@hivesync/shared';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { NoticeModel } from '../src/modules/notices/model.js';
import { PlacementModel } from '../src/modules/placements/model.js';
import { SEED, signIn, useTestEnv, type SignedIn } from './helpers.js';

const env = useTestEnv();

/** Follows the "after" cursor the way the app does, until a page comes back short. */
async function readAllPages(
  s: SignedIn,
  path: string,
  size: number,
  cursor: (last: Record<string, string>) => string,
) {
  const ids: string[] = [];
  for (let after = ''; ;) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await s.agent.get(`${path}${after && `${sep}after=${encodeURIComponent(after)}`}`);
    expect(res.status).toBe(200);
    ids.push(...res.body.map((x: { id: string }) => x.id));
    if (ids.length > 2000) throw new Error('paging never ended');
    if (res.body.length < size) return ids;
    after = cursor(res.body.at(-1));
  }
}

describe('Lists longer than one page', () => {
  it('returns every placement exactly once across pages', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const template = await PlacementModel.findOne({ deletedAt: null }).lean();
    await PlacementModel.insertMany(
      Array.from({ length: MAX_PLACEMENTS_LISTED + 7 }, (_, i) => ({
        ...template,
        _id: randomUUID(),
        // Many share a date, so the _id tie-breaker is what keeps pages apart.
        removeBy: `2026-12-${String(10 + (i % 3)).padStart(2, '0')}`,
      })),
    );
    const expected = await PlacementModel.countDocuments({
      pollinatorBusinessId: template!.pollinatorBusinessId,
      deletedAt: null,
    });

    const ids = await readAllPages(
      aroha,
      '/api/placements?status=all',
      MAX_PLACEMENTS_LISTED,
      (p) => `${p.removeBy}~${p.id}`,
    );
    expect(ids).toHaveLength(expected);
    expect(new Set(ids).size).toBe(expected);
  });

  it('returns every notice exactly once across pages', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const template = await NoticeModel.findOne().lean();
    const sameTime = new Date('2026-11-01T00:00:00.000Z');
    await NoticeModel.collection.insertMany(
      Array.from({ length: MAX_NOTICES_LISTED + 5 }, () => ({
        ...template,
        _id: new Types.ObjectId(),
        updatedAt: sameTime,
      })),
    );
    const expected = await NoticeModel.countDocuments({
      orchardBusinessId: template!.orchardBusinessId,
    });

    const ids = await readAllPages(
      grant,
      '/api/notices',
      MAX_NOTICES_LISTED,
      (n) => `${n.updatedAt}~${n.id}`,
    );
    expect(ids).toHaveLength(expected);
    expect(new Set(ids).size).toBe(expected);
  });

  it('lists only placements changed since a time, for catching up after a long download', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const all = (await aroha.agent.get('/api/placements?status=all')).body as { id: string }[];
    const since = new Date();
    await PlacementModel.updateOne({ _id: all[0]!.id }, { $set: { notes: 'moved hives' } });
    const res = await aroha.agent.get(
      `/api/placements?status=all&changedSince=${encodeURIComponent(since.toISOString())}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.map((p: { id: string }) => p.id)).toEqual([all[0]!.id]);
  });

  it('refuses a malformed cursor', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent.get('/api/placements?after=%7B%22%24gt%22%3A1%7D');
    expect(res.status).toBe(422);
  });
});
