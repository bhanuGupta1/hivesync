import type { NoticeCreate, NoticeListQuery, NoticeUpdate } from '@hivesync/shared';
import mongoose, { Types, type ClientSession } from 'mongoose';
import {
  forbidden,
  HttpError,
  notFound,
  validationFailed,
  versionConflict,
} from '../../lib/errors.js';
import type { EventPublisher } from '../notifications/outbox.js';
import type { OrchardRepository } from '../orchards/repository.js';
import type { UserDoc } from '../users/model.js';
import { toNoticeDto, toNoticeDtos } from './dto.js';
import type { NoticeDoc } from './model.js';
import type { PublishPolicy } from './publishPolicy.js';
import type { NoticeRepository } from './repository.js';
import { assertAllowed } from './state.js';

interface Content {
  blockId: unknown;
  product: string;
  plannedStart: Date;
  plannedEnd: Date;
  beePrecautions: string;
}

function contentKey(c: Content) {
  return [
    String(c.blockId),
    c.product,
    c.plannedStart.getTime(),
    c.plannedEnd.getTime(),
    c.beePrecautions,
  ].join('|');
}

/**
 * Spray notice lifecycle: drafts, publishing, revisions, cancellation and acknowledgement. The
 * lifecycle rules come from the State objects in state.ts, the timing rule from the injected
 * PublishPolicy, and notifications go out through the injected EventPublisher.
 */
export class NoticeService {
  constructor(
    private readonly notices: NoticeRepository,
    private readonly orchards: OrchardRepository,
    private readonly events: EventPublisher,
    private readonly publishPolicy: PublishPolicy,
  ) {}

  async list(user: UserDoc, query: NoticeListQuery) {
    const filter: { orchardId?: string; state?: string } = {};
    if (query.orchardId) filter.orchardId = query.orchardId;
    if (query.state) filter.state = query.state;
    return toNoticeDtos(await this.notices.list(user, filter, query.after));
  }

  async get(user: UserDoc, id: string) {
    const notice = await this.notices.findVisible(user, id);
    if (!notice) throw notFound('Spray notice');
    return toNoticeDto(notice.toObject());
  }

  async create(user: UserDoc, input: NoticeCreate, now: Date) {
    const found = await this.orchards.findOwnedBlock(user, input.orchardId, input.blockId);
    if (!found) throw forbidden('You can only plan sprays on your own orchard blocks');
    if (
      !found.orchard.pollinatorBusinessIds.some((id) => id.toString() === input.recipientBusinessId)
    ) {
      throw validationFailed([
        {
          path: 'recipientBusinessId',
          message: 'Choose a pollination business working on this orchard',
        },
      ]);
    }
    const notice = await this.notices.create({
      orchardId: input.orchardId,
      orchardBusinessId: user.businessId,
      recipientBusinessId: input.recipientBusinessId,
      state: 'draft',
      content: {
        blockId: input.blockId,
        product: input.product,
        plannedStart: new Date(input.plannedStart),
        plannedEnd: new Date(input.plannedEnd),
        beePrecautions: input.beePrecautions,
      },
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
    });
    return toNoticeDto(notice.toObject());
  }

  /** Edits a draft, or revises a published notice (a new revision that needs a new acknowledgement). */
  async update(user: UserDoc, id: string, input: NoticeUpdate, now: Date) {
    return this.transaction(async (session) => {
      const notice = await this.loadOwned(user, id, input.baseVersion, session);
      const action = notice.state === 'published' ? 'revise' : 'edit';
      assertAllowed(notice.state, action);

      // Only a changed block needs checking against the orchard's blocks.
      if (input.blockId && !notice.content.blockId.equals(input.blockId)) {
        const found = await this.orchards.findOwnedBlock(
          user,
          notice.orchardId.toString(),
          input.blockId,
        );
        if (!found)
          throw validationFailed([{ path: 'blockId', message: 'Choose a block on this orchard' }]);
      }

      const next: Content = {
        blockId: input.blockId ? new Types.ObjectId(input.blockId) : notice.content.blockId,
        product: input.product ?? notice.content.product,
        plannedStart: input.plannedStart
          ? new Date(input.plannedStart)
          : notice.content.plannedStart,
        plannedEnd: input.plannedEnd ? new Date(input.plannedEnd) : notice.content.plannedEnd,
        beePrecautions: input.beePrecautions ?? notice.content.beePrecautions,
      };
      if (next.plannedEnd <= next.plannedStart) {
        throw validationFailed([
          { path: 'plannedEnd', message: 'Planned finish must be after the planned start' },
        ]);
      }
      if (contentKey(next) === contentKey(notice.content)) return toNoticeDto(notice.toObject());

      notice.content = next as typeof notice.content;
      if (action === 'revise') {
        this.publishPolicy.assertCanPublish(next.plannedStart, now);
        const revision = (notice.currentRevision ?? 0) + 1;
        notice.revisions.push({
          ...(next as typeof notice.content),
          number: revision,
          publishedAt: now,
          publishedBy: user._id,
        });
        notice.currentRevision = revision;
        await this.events.publish(session, 'notice.revised', {
          noticeId: notice.id,
          revision,
          actorId: user.id,
        });
      }
      notice.version += 1;
      await notice.save({ session });
      return toNoticeDto(notice.toObject());
    });
  }

  async publish(user: UserDoc, id: string, baseVersion: number, now: Date) {
    return this.transaction(async (session) => {
      const notice = await this.loadOwned(user, id, baseVersion, session);
      notice.state = assertAllowed(notice.state, 'publish');
      this.publishPolicy.assertCanPublish(notice.content.plannedStart, now);
      notice.revisions.push({
        ...notice.toObject().content,
        number: 1,
        publishedAt: now,
        publishedBy: user._id,
      });
      notice.currentRevision = 1;
      notice.version += 1;
      await notice.save({ session });
      await this.events.publish(session, 'notice.published', {
        noticeId: notice.id,
        revision: 1,
        actorId: user.id,
      });
      return toNoticeDto(notice.toObject());
    });
  }

  /** Cancelling is always allowed for a published notice, however close the spray is. */
  async cancel(user: UserDoc, id: string, baseVersion: number, now: Date) {
    return this.transaction(async (session) => {
      const notice = await this.loadOwned(user, id, baseVersion, session);
      notice.state = assertAllowed(notice.state, 'cancel');
      notice.cancelledAt = now;
      notice.version += 1;
      await notice.save({ session });
      await this.events.publish(session, 'notice.cancelled', {
        noticeId: notice.id,
        actorId: user.id,
      });
      return toNoticeDto(notice.toObject());
    });
  }

  async remove(user: UserDoc, id: string, baseVersion: number) {
    await this.transaction(async (session) => {
      const notice = await this.loadOwned(user, id, baseVersion, session);
      assertAllowed(notice.state, 'delete');
      await this.notices.deleteById(notice._id, session);
    });
  }

  /** Records receipt of the current revision, once per pollination business. */
  async acknowledge(user: UserDoc, id: string, revision: number, now: Date) {
    if (!Types.ObjectId.isValid(id)) throw notFound('Spray notice');
    return this.transaction(async (session) => {
      const updated = await this.notices.acknowledgeCurrent(user, id, revision, now, session);
      if (updated) {
        await this.events.publish(session, 'notice.acknowledged', {
          noticeId: id,
          revision,
          actorId: user.id,
        });
        return toNoticeDto(updated.toObject());
      }

      const notice = await this.notices.findVisible(user, id, session);
      if (!notice) throw notFound('Spray notice');
      assertAllowed(notice.state, 'acknowledge');
      if (notice.currentRevision !== revision) {
        throw new HttpError(
          409,
          'version_conflict',
          'A newer revision of this notice exists. Please review it first.',
          {
            current: await toNoticeDto(notice.toObject()),
          },
        );
      }
      // Already acknowledged by this business: acknowledging again changes nothing.
      return toNoticeDto(notice.toObject());
    });
  }

  private async loadOwned(
    user: UserDoc,
    id: string,
    baseVersion: number,
    session: ClientSession,
  ): Promise<NoticeDoc> {
    const notice = await this.notices.findOwned(user, id, session);
    if (!notice) throw notFound('Spray notice');
    if (notice.version !== baseVersion) throw versionConflict(await toNoticeDto(notice.toObject()));
    return notice;
  }

  private transaction<T>(work: (session: ClientSession) => Promise<T>) {
    return mongoose.connection.transaction(work);
  }
}
