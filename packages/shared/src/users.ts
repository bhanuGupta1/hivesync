import { z } from 'zod';
import type { Role } from './common.js';

export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: Role;
  businessId: string;
  businessName: string;
  onboardedAt: string | null;
}

export interface SessionDto {
  user: UserDto;
  csrfToken: string;
}

export const meUpdateSchema = z.strictObject({
  onboarded: z.literal(true).optional(),
});

export const googleLoginSchema = z.strictObject({
  credential: z.string().min(20).max(4096),
});

export const devLoginSchema = z.strictObject({
  email: z.email(),
});

export interface BlockDto {
  id: string;
  code: string;
  name: string;
  variety: string;
  hectares: number;
}

export interface BusinessRef {
  id: string;
  name: string;
}

export interface OrchardDto {
  id: string;
  name: string;
  region: string;
  businessId: string;
  businessName: string;
  pollinators: BusinessRef[];
  blocks: BlockDto[];
}

export const pushSubscriptionSchema = z.strictObject({
  endpoint: z.url().startsWith('https://', 'Push endpoints must use HTTPS'),
  expirationTime: z.number().nullable().optional(),
  // Checked by shape so a broken subscription is refused here, not when encryption fails later:
  // p256dh is an uncompressed P-256 point (65 bytes, so it starts with 0x04 = "B" in base64url)
  // and auth is a 16-byte secret.
  keys: z.strictObject({
    p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}=?$/, 'Invalid push key'),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/, 'Invalid push key'),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.strictObject({
  endpoint: z.url(),
});
