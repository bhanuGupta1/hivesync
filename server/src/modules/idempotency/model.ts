import { model, Schema } from 'mongoose';

const operationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true },
  fingerprint: { type: String, required: true },
  status: { type: Number, required: true },
  response: { type: Schema.Types.Mixed, required: true },
  createdAt: { type: Date, required: true, default: () => new Date() },
});

operationSchema.index({ userId: 1, key: 1 }, { unique: true });
// Operation records are kept for 30 days; offline clients replay well within that window.
operationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const OperationModel = model('Operation', operationSchema);
