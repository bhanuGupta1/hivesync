import type { ClientSession } from 'mongoose';
import { OutboxModel, type EventType } from './outboxModel.js';

export interface EventPayloads {
  'placement.created': {
    placementId: string;
    orchardId: string;
    blockId: string;
    hiveCount: number;
    actorId: string;
  };
  'placement.collected': {
    placementId: string;
    orchardId: string;
    blockId: string;
    hiveCount: number;
    actorId: string;
  };
  'notice.published': { noticeId: string; revision: number; actorId: string };
  'notice.revised': { noticeId: string; revision: number; actorId: string };
  'notice.cancelled': { noticeId: string; actorId: string };
  'notice.acknowledged': { noticeId: string; revision: number; actorId: string };
}

/** Services announce what happened; they don't know who is told or how. */
export interface EventPublisher {
  publish<K extends EventType>(
    session: ClientSession,
    type: K,
    payload: EventPayloads[K],
  ): Promise<void>;
}

/** Writes events to the outbox inside the caller's transaction, so an event exists only if the change committed. */
export class OutboxPublisher implements EventPublisher {
  async publish<K extends EventType>(session: ClientSession, type: K, payload: EventPayloads[K]) {
    await OutboxModel.create([{ type, payload }], { session });
  }
}
