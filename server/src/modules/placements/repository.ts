import {
  MAX_PLACEMENTS_LISTED,
  type PlacementDto,
  type PlacementListQuery,
} from '@hivesync/shared';
import type { ClientSession } from 'mongoose';
import type { OrchardRepository } from '../orchards/repository.js';
import type { UserDoc } from '../users/model.js';
import { PlacementModel, type Placement } from './model.js';

export type PlacementRecord = Placement & { _id: string; createdAt: Date; updatedAt: Date };
export type NewPlacement = Omit<Placement, 'createdAt' | 'updatedAt'> & { _id: string };

/** MongoDB access for hive placements. Every query is limited to what the caller may see or change. */
export class PlacementRepository {
  constructor(private readonly orchards: OrchardRepository) {}

  /** A beekeeper sees their business's placements; a manager sees placements on their orchards. */
  private async readScope(user: UserDoc) {
    if (user.role === 'beekeeper') return { pollinatorBusinessId: user.businessId };
    return { orchardId: { $in: await this.orchards.ownedOrchardIds(user.businessId) } };
  }

  async list(user: UserDoc, query: PlacementListQuery) {
    const wanted: Record<string, unknown> = { deletedAt: null };
    if (query.orchardId) wanted.orchardId = query.orchardId;
    if (query.blockId) wanted.blockId = query.blockId;
    if (query.status === 'active') wanted.collectedOn = null;
    if (query.status === 'collected') wanted.collectedOn = { $ne: null };
    if (query.changedSince) wanted.updatedAt = { $gte: new Date(query.changedSince) };
    if (query.after) {
      // Keyset paging on the list order (removeBy, then _id), so pages never skip or repeat.
      const [removeBy, id] = query.after.split('~');
      wanted.$or = [{ removeBy: { $gt: removeBy } }, { removeBy, _id: { $gt: id } }];
    }
    // $and, not a merge: a filter may only narrow the caller's scope, never replace part of it.
    return PlacementModel.find({ $and: [await this.readScope(user), wanted] })
      .sort({ removeBy: 1, _id: 1 })
      .limit(MAX_PLACEMENTS_LISTED)
      .lean<PlacementRecord[]>();
  }

  async findVisible(user: UserDoc, id: string) {
    return PlacementModel.findOne({
      _id: id,
      ...(await this.readScope(user)),
      deletedAt: null,
    }).lean<PlacementRecord>();
  }

  /** Any record with this id, including deleted ones and other businesses' (to detect id collisions). */
  findAnyById(id: string, session: ClientSession) {
    return PlacementModel.findById(id).session(session).lean<PlacementRecord>();
  }

  findOwnedActive(user: UserDoc, id: string, session: ClientSession) {
    return PlacementModel.findOne({
      _id: id,
      pollinatorBusinessId: user.businessId,
      deletedAt: null,
    })
      .session(session)
      .lean<PlacementRecord>();
  }

  async create(doc: NewPlacement, session: ClientSession) {
    const [created] = await PlacementModel.create([doc], { session });
    return created!.toObject() as PlacementRecord;
  }

  /** Applies a change only if the stored version still equals baseVersion, so no update is lost. */
  updateIfVersion(
    user: UserDoc,
    id: string,
    baseVersion: number,
    set: Record<string, unknown>,
    session: ClientSession,
  ) {
    return PlacementModel.findOneAndUpdate(
      { _id: id, pollinatorBusinessId: user.businessId, deletedAt: null, version: baseVersion },
      { $set: { ...set, updatedBy: user._id }, $inc: { version: 1 } },
      { returnDocument: 'after', session },
    ).lean<PlacementRecord>();
  }
}

export function toPlacementDto(p: PlacementRecord): PlacementDto {
  return {
    id: p._id,
    orchardId: p.orchardId.toString(),
    blockId: p.blockId.toString(),
    pollinatorBusinessId: p.pollinatorBusinessId.toString(),
    hiveCount: p.hiveCount,
    placedOn: p.placedOn,
    removeBy: p.removeBy,
    collectedOn: p.collectedOn ?? null,
    notes: p.notes ?? '',
    version: p.version,
    createdBy: p.createdBy.toString(),
    updatedBy: p.updatedBy.toString(),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    deletedAt: p.deletedAt ? p.deletedAt.toISOString() : null,
  };
}
