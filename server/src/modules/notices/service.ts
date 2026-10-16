import type { NoticeCreate, NoticeListQuery, NoticeUpdate } from '@hivesync/shared';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { forbidden, HttpError, notFound, validationFailed, versionConflict } from '../../lib/errors.js';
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
  return [String(c.blockId), c.product, c.plannedStart.getTime(), c.plannedEnd.getTime(), c.beePrecautions].join('|');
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
    if (user.role === 'beekeeper' && query.state === 'draft') return [];
    const filter: { orchardId?: string; state?: string } = {};
    if (query.orchardId) filter.orchardId = query.orchardId;
    if (query.state) filter.state = query.state;
    return toNoticeDtos(await this.notices.list(user, filter));
  }

  async get(user: UserDoc, id: string) {
    const notice = await this.notices.findVisible(user, id);
    if (!notice) throw notFound('Spray notice');
    return toNoticeDto(notice.toObject());
  }

  async create(user: UserDoc, input: NoticeCreate, now: Date) {
    const found = await this.orchards.findOwnedBlock(user, input.orchardId, input.blockId);
    if (!found) throw forbidden('You can only plan sprays on your own orchard blocks');
    if (!found.orchard.pollinatorBusinessIds.some((id) => id.toString() === input.recipientBusinessId)) {
      throw validationFailed([{ path: 'recipientBusinessId', message: 'Choose a pollination business working on this orchard' }]);
    }
    const notice = await this.notices.create({
      orchardId: input.orchardId,
      orchardBusinessId: user.businessId,
      recipientBusinessId: input.recipientBusinessId,
