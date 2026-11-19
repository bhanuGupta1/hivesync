import { model, Schema, type InferSchemaType } from 'mongoose';

const placementSchema = new Schema(
  {
    // Client-generated UUID so a placement can be created offline and replayed safely.
    _id: { type: String, required: true },
    orchardId: { type: Schema.Types.ObjectId, ref: 'Orchard', required: true },
    blockId: { type: Schema.Types.ObjectId, required: true },
    pollinatorBusinessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    hiveCount: { type: Number, required: true, min: 1 },
    placedOn: { type: String, required: true },
    removeBy: { type: String, required: true },
    collectedOn: { type: String, default: null },
    notes: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, required: true, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Each list query: the caller's scope, then the remove-by order it is returned in.
placementSchema.index({ pollinatorBusinessId: 1, deletedAt: 1, removeBy: 1, _id: 1 });
placementSchema.index({ orchardId: 1, deletedAt: 1, removeBy: 1, _id: 1 });

export type Placement = InferSchemaType<typeof placementSchema>;
export const PlacementModel = model('Placement', placementSchema);
