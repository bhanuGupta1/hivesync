import { MAX_NOTICES_LISTED } from '@hivesync/shared';
import { Types, type ClientSession } from 'mongoose';
import type { UserDoc } from '../users/model.js';
import type { NoticeRecord } from './dto.js';
import { NoticeModel, type NoticeDoc } from './model.js';

/** MongoDB access for spray notices, always scoped to the caller's business. */
export class NoticeRepository {
  /** Managers see every notice for their business's orchards; beekeepers see what was sent to them. */
  readScope(user: UserDoc): Record<string, unknown> {
    return user.role === 'orchardManager'
      ? { orchardBusinessId: user.businessId }
      : { recipientBusinessId: user.businessId, state: { $in: ['published', 'cancelled'] } };
  }

  list(user: UserDoc, filter: { orchardId?: string; state?: string }, after?: string) {
    // $and, not a merge: a filter may only narrow the caller's scope, never replace part of it.
    const scoped: Record<string, unknown>[] = [this.readScope(user), filter];
    if (after) {
      // Keyset paging on the list order (newest updatedAt, then _id), so pages never skip or repeat.
      const [at, id] = after.split('~');
      const updatedAt = new Date(at!);
      scoped.push({
        $or: [
          { updatedAt: { $lt: updatedAt } },
          { updatedAt, _id: { $lt: new Types.ObjectId(id) } },
        ],
      });
    }
    return NoticeModel.find({ $and: scoped })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(MAX_NOTICES_LISTED)
      .lean<NoticeRecord[]>();
  }

  findVisible(user: UserDoc, id: string, session?: ClientSession) {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return NoticeModel.findOne({ _id: id, ...this.readScope(user) }).session(
      session ?? null,
    ) as unknown as Promise<NoticeDoc | null>;
  }

  /** A notice owned by the manager's business, loaded for changing inside a transaction. */
  findOwned(user: UserDoc, id: string, session: ClientSession) {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return NoticeModel.findOne({ _id: id, orchardBusinessId: user.businessId }).session(session);
  }

  create(doc: Record<string, unknown>) {
    return NoticeModel.create(doc);
  }

  deleteById(id: Types.ObjectId, session: ClientSession) {
    return NoticeModel.deleteOne({ _id: id }, { session });
  }

  /**
   * Adds an acknowledgement only if the revision is still the current published one and this
   * business hasn't acknowledged it yet. Returns null when nothing changed.
   */
  acknowledgeCurrent(
    user: UserDoc,
    id: string,
    revision: number,
    at: Date,
    session: ClientSession,
  ) {
    return NoticeModel.findOneAndUpdate(
      {
        _id: id,
        recipientBusinessId: user.businessId,
        state: 'published',
        currentRevision: revision,
        'acknowledgements.revision': { $ne: revision },
      },
      { $push: { acknowledgements: { revision, userId: user._id, at } } },
      { returnDocument: 'after', session },
    );
  }
}
