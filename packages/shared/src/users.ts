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
  keys: z.strictObject({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.strictObject({
  endpoint: z.url(),
});
