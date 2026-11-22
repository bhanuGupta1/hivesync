import type { ErrorCode } from '@hivesync/shared';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, 'bad_request', message, details);

export const validationFailed = (details: unknown, message = 'Some fields need attention') =>
  new HttpError(422, 'validation_failed', message, details);

export const unauthenticated = (message = 'Please sign in') =>
  new HttpError(401, 'unauthenticated', message);

export const forbidden = (message = 'You do not have access to this') =>
  new HttpError(403, 'forbidden', message);

export const notFound = (what = 'Record') => new HttpError(404, 'not_found', `${what} not found`);

export const versionConflict = (current: unknown) =>
  new HttpError(409, 'version_conflict', 'This record was changed by someone else', { current });

export const invalidTransition = (message: string) =>
  new HttpError(409, 'invalid_transition', message);
