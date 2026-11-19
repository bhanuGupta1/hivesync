import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { NoticeModel } from '../src/modules/notices/model.js';
import { PlacementModel } from '../src/modules/placements/model.js';
import { useTestEnv } from './helpers.js';

useTestEnv();

/** Stage names in a query's winning plan, e.g. ['FETCH', 'IXSCAN']. */
async function planStages(query: { explain: () => Promise<unknown> }) {
  const explained = (await query.explain()) as { queryPlanner: { winningPlan: unknown } };
  const stages: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const { stage, inputStage, inputStages, queryPlan } = node as Record<string, unknown>;
    if (typeof stage === 'string') stages.push(stage);
    for (const child of [inputStage, queryPlan, ...((inputStages as unknown[]) ?? [])]) walk(child);
  };
  walk(explained.queryPlanner.winningPlan);
  return stages;
}

describe('List queries are served in order by an index', () => {
  const business = new Types.ObjectId();

  it.each([
    [
      'beekeeper placements',
      () =>
        PlacementModel.find({
          $and: [{ pollinatorBusinessId: business }, { deletedAt: null }],
        }).sort({ removeBy: 1, _id: 1 }),
    ],
    [
      "manager's placements across orchards",
      () =>
        PlacementModel.find({
          $and: [
            { orchardId: { $in: [new Types.ObjectId(), new Types.ObjectId()] } },
            { deletedAt: null },
          ],
        }).sort({ removeBy: 1, _id: 1 }),
    ],
    [
      "manager's notices",
      () =>
        NoticeModel.find({ $and: [{ orchardBusinessId: business }, {}] }).sort({
          updatedAt: -1,
          _id: -1,
        }),
    ],
    [
      "beekeeper's notices",
      () =>
        NoticeModel.find({
          $and: [{ recipientBusinessId: business, state: { $in: ['published', 'cancelled'] } }, {}],
        }).sort({ updatedAt: -1, _id: -1 }),
    ],
  ])('%s', async (_name, query) => {
    await Promise.all([PlacementModel.createIndexes(), NoticeModel.createIndexes()]);
    const stages = await planStages(query());
    expect(stages).toContain('IXSCAN');
    expect(stages).not.toContain('SORT');
  });
});
