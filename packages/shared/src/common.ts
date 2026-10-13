import { z } from 'zod';

export const ROLES = ['beekeeper', 'orchardManager'] as const;
export type Role = (typeof ROLES)[number];

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const uuidSchema = z.uuid({ message: 'Invalid id' });

/** A calendar date without a time zone, e.g. 2026-10-12. */
export const calendarDateSchema = z.iso.date({ message: 'Use the format YYYY-MM-DD' });

/** An instant with an explicit UTC offset, e.g. 2026-10-20T06:00:00+13:00. */
export const instantSchema = z.iso.datetime({ offset: true, message: 'Invalid date and time' });

export const baseVersionSchema = z.int().min(0);

export const ERROR_CODES = [
  'bad_request',
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'csrf_failed',
  'not_found',
  'version_conflict',
  'invalid_transition',
  'notice_too_late',
  'idempotency_mismatch',
  'rate_limited',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
}
