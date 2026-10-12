import { model, Schema, type InferSchemaType } from 'mongoose';

const businessSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    kind: { type: String, required: true, enum: ['pollination', 'orchard'] },
  },
  { timestamps: true },
);

export type Business = InferSchemaType<typeof businessSchema>;
export const BusinessModel = model('Business', businessSchema);
