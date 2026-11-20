import { z } from 'zod';
import { baseVersionSchema, instantSchema, objectIdSchema } from './common.js';

/** Project rule: publishing or revising needs this much notice before the planned start. */
export const NOTICE_MIN_LEAD_HOURS = 24;

export const NOTICE_STATES = ['draft', 'published', 'cancelled'] as const;
export type NoticeState = (typeof NOTICE_STATES)[number];

const noticeFields = {
  blockId: objectIdSchema,
  product: z.string().trim().min(2, 'Enter the product name').max(120),
  plannedStart: instantSchema,
  plannedEnd: instantSchema,
  beePrecautions: z
    .string()
    .trim()
    .min(5, 'Copy the bee precautions from the product label')
    .max(1000, 'Bee precautions are limited to 1000 characters'),
};

function endAfterStart(n: { plannedStart?: string; plannedEnd?: string }) {
  if (!n.plannedStart || !n.plannedEnd) return true;
  return Date.parse(n.plannedEnd) > Date.parse(n.plannedStart);
}

const endAfterStartIssue = {
  path: ['plannedEnd'],
  message: 'Planned finish must be after the planned start',
};

export const noticeCreateSchema = z
  .strictObject({ orchardId: objectIdSchema, recipientBusinessId: objectIdSchema, ...noticeFields })
  .refine(endAfterStart, endAfterStartIssue);
export type NoticeCreate = z.infer<typeof noticeCreateSchema>;

export const noticeUpdateSchema = z
  .strictObject({
    baseVersion: baseVersionSchema,
    blockId: noticeFields.blockId.optional(),
    product: noticeFields.product.optional(),
    plannedStart: noticeFields.plannedStart.optional(),
    plannedEnd: noticeFields.plannedEnd.optional(),
    beePrecautions: noticeFields.beePrecautions.optional(),
  })
  .refine(endAfterStart, endAfterStartIssue);
export type NoticeUpdate = z.infer<typeof noticeUpdateSchema>;

export const noticeVersionSchema = z.strictObject({ baseVersion: baseVersionSchema });

export const acknowledgeSchema = z.strictObject({
  revision: z.int().min(1),
});

/** Notices per page of the list; the client asks for the next page while pages come back full. */
export const MAX_NOTICES_LISTED = 200;

export const noticeListQuerySchema = z.strictObject({
  orchardId: objectIdSchema.optional(),
  state: z.enum(NOTICE_STATES).optional(),
  /** Continue after this notice, written "updatedAt~id" from the last one of a full page. */
  after: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z~[a-f0-9]{24}$/, 'Invalid page cursor')
    .optional(),
});
export type NoticeListQuery = z.infer<typeof noticeListQuerySchema>;

export interface NoticeContent {
  blockId: string;
  product: string;
  plannedStart: string;
  plannedEnd: string;
  beePrecautions: string;
}

export interface NoticeRevisionDto extends NoticeContent {
  number: number;
  publishedAt: string;
  publishedBy: string;
}

export interface NoticeHistoryEntry {
  type: 'created' | 'published' | 'revised' | 'acknowledged' | 'cancelled';
  at: string;
  userName: string;
  revision: number | null;
}

export interface AcknowledgementDto {
  revision: number;
  userId: string;
  userName: string;
  at: string;
}

export interface NoticeDto {
  id: string;
  orchardId: string;
  orchardBusinessId: string;
  recipientBusinessId: string;
  state: NoticeState;
  /** Draft content for drafts; the current revision for published and cancelled notices. */
  current: NoticeContent;
  currentRevision: number | null;
  revisions: NoticeRevisionDto[];
  acknowledgements: AcknowledgementDto[];
  /** True when the current published revision has been acknowledged. */
  acknowledged: boolean;
  cancelledAt: string | null;
  /** Newest first. */
  history: NoticeHistoryEntry[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}
