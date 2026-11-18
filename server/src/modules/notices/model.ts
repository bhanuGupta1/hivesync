import { NOTICE_STATES } from '@hivesync/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const contentFields = {
  blockId: { type: Schema.Types.ObjectId, required: true },
  product: { type: String, required: true },
  plannedStart: { type: Date, required: true },
  plannedEnd: { type: Date, required: true },
  beePrecautions: { type: String, required: true },
};

const draftSchema = new Schema(contentFields, { _id: false });

const revisionSchema = new Schema(
  {
    number: { type: Number, required: true },
    ...contentFields,
    publishedAt: { type: Date, required: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false },
);

const acknowledgementSchema = new Schema(
  {
    revision: { type: Number, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const noticeSchema = new Schema(
  {
    orchardId: { type: Schema.Types.ObjectId, ref: 'Orchard', required: true },
    orchardBusinessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    recipientBusinessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    state: { type: String, required: true, enum: NOTICE_STATES, default: 'draft' },
    // The editable content: the draft before publishing, then a mirror of the latest revision.
    content: { type: draftSchema, required: true },
    revisions: { type: [revisionSchema], default: [] },
    currentRevision: { type: Number, default: null },
    acknowledgements: { type: [acknowledgementSchema], default: [] },
    cancelledAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, required: true, default: 1 },
  },
  { timestamps: true },
);

// Each list query: the caller's business (and state), newest change first.
// Equality, then sort, then range: a beekeeper's state filter is an $in, so it comes last.
noticeSchema.index({ orchardBusinessId: 1, updatedAt: -1, _id: -1 });
noticeSchema.index({ recipientBusinessId: 1, updatedAt: -1, _id: -1, state: 1 });

export type Notice = InferSchemaType<typeof noticeSchema>;
export type NoticeDoc = HydratedDocument<Notice>;
export const NoticeModel = model('SprayNotice', noticeSchema);
