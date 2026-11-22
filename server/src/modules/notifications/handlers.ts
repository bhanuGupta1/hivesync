import type { Types } from 'mongoose';
import { NoticeModel } from '../notices/model.js';
import { OrchardModel } from '../orchards/model.js';
import type { PushMessage } from '../push/sender.js';
import { UserModel } from '../users/model.js';
import type { EventPayloads } from './outbox.js';
import type { EventType } from './outboxModel.js';

export interface Delivery {
  userIds: Types.ObjectId[];
  message: PushMessage;
}

type Handler<K extends EventType> = (payload: EventPayloads[K]) => Promise<Delivery | null>;

async function usersOf(
  businessId: Types.ObjectId | undefined,
  role: 'beekeeper' | 'orchardManager',
  exclude: string,
) {
  if (!businessId) return [];
  const users = await UserModel.find(
    { businessId, role, active: true, _id: { $ne: exclude } },
    { _id: 1 },
  ).lean();
  return users.map((u) => u._id);
}

async function orchardManagers(orchardId: string, exclude: string) {
  const orchard = await OrchardModel.findById(orchardId, { businessId: 1 }).lean();
  return usersOf(orchard?.businessId, 'orchardManager', exclude);
}

async function noticeParties(noticeId: string) {
  return NoticeModel.findById(noticeId, { recipientBusinessId: 1, orchardBusinessId: 1 }).lean();
}

/**
 * Observer: one handler per event type decides who hears about it and what they see. Lock-screen
 * text stays generic; details are only shown inside the signed-in app.
 */
export const handlers: { [K in EventType]: Handler<K> } = {
  'placement.created': async (p) => ({
    userIds: await orchardManagers(p.orchardId, p.actorId),
    message: {
      title: 'Hives placed',
      body: `${p.hiveCount} hives were placed on one of your blocks.`,
      url: '/placements',
      tag: `placement-${p.placementId}`,
    },
  }),
  'placement.collected': async (p) => ({
    userIds: await orchardManagers(p.orchardId, p.actorId),
    message: {
      title: 'Hives collected',
      body: `${p.hiveCount} hives were collected from one of your blocks.`,
      url: '/placements',
      tag: `placement-${p.placementId}`,
    },
  }),
  'notice.published': async (p) => {
    const notice = await noticeParties(p.noticeId);
    return {
      userIds: await usersOf(notice?.recipientBusinessId, 'beekeeper', p.actorId),
      message: {
        title: 'New spray notice',
        body: 'A spray is planned near your hives. Please review and acknowledge it.',
        url: `/notices/${p.noticeId}`,
        tag: `notice-${p.noticeId}`,
      },
    };
  },
  'notice.revised': async (p) => {
    const notice = await noticeParties(p.noticeId);
    return {
      userIds: await usersOf(notice?.recipientBusinessId, 'beekeeper', p.actorId),
      message: {
        title: 'Spray notice updated',
        body: `Revision ${p.revision} needs your acknowledgement.`,
        url: `/notices/${p.noticeId}`,
        tag: `notice-${p.noticeId}`,
      },
    };
  },
  'notice.cancelled': async (p) => {
    const notice = await noticeParties(p.noticeId);
    return {
      userIds: await usersOf(notice?.recipientBusinessId, 'beekeeper', p.actorId),
      message: {
        title: 'Spray cancelled',
        body: 'A planned spray near your hives was cancelled.',
        url: `/notices/${p.noticeId}`,
        tag: `notice-${p.noticeId}`,
      },
    };
  },
  'notice.acknowledged': async (p) => {
    const notice = await noticeParties(p.noticeId);
    return {
      userIds: await usersOf(notice?.orchardBusinessId, 'orchardManager', p.actorId),
      message: {
        title: 'Spray notice acknowledged',
        body: `Revision ${p.revision} was acknowledged.`,
        url: `/notices/${p.noticeId}`,
        tag: `notice-${p.noticeId}`,
      },
    };
  },
};
