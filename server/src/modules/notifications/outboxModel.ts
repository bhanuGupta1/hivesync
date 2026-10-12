import { model, Schema, type InferSchemaType } from 'mongoose';

export const EVENT_TYPES = [
  'placement.created',
  'placement.collected',
  'notice.published',
  'notice.revised',
  'notice.cancelled',
  'notice.acknowledged',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const outboxSchema = new Schema(
  {
    type: { type: String, required: true, enum: EVENT_TYPES },
    payload: { type: Schema.Types.Mixed, required: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, required: true, default: () => new Date() },
    lockedUntil: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { timestamps: true },
);

outboxSchema.index({ sentAt: 1, nextAttemptAt: 1 });

export type OutboxEvent = InferSchemaType<typeof outboxSchema>;
export const OutboxModel = model('OutboxEvent', outboxSchema);
