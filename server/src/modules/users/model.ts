import { ROLES } from '@hivesync/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    googleSub: { type: String, unique: true, sparse: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, required: true, enum: ROLES },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    active: { type: Boolean, default: true },
    onboardedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model('User', userSchema);
