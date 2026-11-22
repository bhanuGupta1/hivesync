import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const blockSchema = new Schema({
  code: { type: String, required: true, trim: true },
  name: { type: String, required: true, trim: true },
  variety: { type: String, required: true, trim: true },
  hectares: { type: Number, required: true, min: 0 },
});

const orchardSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    region: { type: String, required: true, trim: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    pollinatorBusinessIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Business',
      default: [],
      index: true,
    },
    blocks: { type: [blockSchema], default: [] },
  },
  { timestamps: true },
);

export type Orchard = InferSchemaType<typeof orchardSchema>;
export type OrchardDoc = HydratedDocument<Orchard>;
export const OrchardModel = model('Orchard', orchardSchema);
