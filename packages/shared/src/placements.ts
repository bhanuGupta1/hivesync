import { z } from 'zod';
import { baseVersionSchema, calendarDateSchema, instantSchema, objectIdSchema } from './common.js';

export const MAX_HIVES_PER_PLACEMENT = 500;

/** The most placements one list request returns; a full page means the list may be incomplete. */
export const MAX_PLACEMENTS_LISTED = 500;

const hiveCountSchema = z
  .int({ message: 'Hive count must be a whole number' })
  .min(1, 'At least one hive')
  .max(MAX_HIVES_PER_PLACEMENT, `At most ${MAX_HIVES_PER_PLACEMENT} hives per placement`);

const notesSchema = z.string().trim().max(500, 'Notes are limited to 500 characters');

export const placementCreateSchema = z
  .strictObject({
    orchardId: objectIdSchema,
    blockId: objectIdSchema,
    hiveCount: hiveCountSchema,
    placedOn: calendarDateSchema,
    removeBy: calendarDateSchema,
    notes: notesSchema.optional(),
  })
  .refine((p) => p.removeBy >= p.placedOn, {
    path: ['removeBy'],
    message: 'Remove-by date cannot be before the placed date',
  });
export type PlacementCreate = z.infer<typeof placementCreateSchema>;

export const placementUpdateSchema = z.strictObject({
  baseVersion: baseVersionSchema,
  blockId: objectIdSchema.optional(),
  hiveCount: hiveCountSchema.optional(),
  placedOn: calendarDateSchema.optional(),
  removeBy: calendarDateSchema.optional(),
  collectedOn: calendarDateSchema.nullable().optional(),
  notes: notesSchema.optional(),
});
export type PlacementUpdate = z.infer<typeof placementUpdateSchema>;

/** Rules that need the merged record, so they are checked after an update is applied. */
export function placementDateProblems(p: {
  placedOn: string;
  removeBy: string;
  collectedOn?: string | null;
}): { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];
  if (p.removeBy < p.placedOn) {
    problems.push({ path: 'removeBy', message: 'Remove-by date cannot be before the placed date' });
  }
  if (p.collectedOn && p.collectedOn < p.placedOn) {
    problems.push({
      path: 'collectedOn',
      message: 'Collected date cannot be before the placed date',
    });
  }
  return problems;
}

export const placementListQuerySchema = z.strictObject({
  orchardId: objectIdSchema.optional(),
  blockId: objectIdSchema.optional(),
  status: z.enum(['active', 'collected', 'all']).default('all'),
  /** Continue after this placement, written "removeBy~id" from the last one of a full page. */
  after: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}~[A-Za-z0-9-]{1,64}$/, 'Invalid page cursor')
    .optional(),
  /** Only placements changed at or after this time (an ISO timestamp). */
  changedSince: instantSchema.optional(),
});
export type PlacementListQuery = z.infer<typeof placementListQuerySchema>;

export interface PlacementDto {
  id: string;
  orchardId: string;
  blockId: string;
  pollinatorBusinessId: string;
  hiveCount: number;
  placedOn: string;
  removeBy: string;
  collectedOn: string | null;
  notes: string;
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
