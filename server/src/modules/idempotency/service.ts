import { createHash } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import type { UserDoc } from '../users/model.js';
import { OperationModel } from './model.js';

export interface OperationResult<T> {
  status: number;
  body: T;
}

const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

export function requireIdempotencyKey(value: string | undefined) {
  if (!value || !KEY_PATTERN.test(value)) {
    throw new HttpError(
      400,
      'bad_request',
      'Idempotency-Key header is required (8-100 letters, digits, - or _)',
    );
  }
  return value;
}

/** Stable JSON so the same logical request always produces the same fingerprint. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function fingerprint(method: string, path: string, body: unknown) {
  return createHash('sha256')
    .update(`${method} ${path} ${canonical(body)}`)
    .digest('hex');
}

function isDuplicateKey(err: unknown) {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

/**
 * Makes offline replays safe: a mutation runs at most once per (user, key). The mutation and its
 * operation record commit in the same transaction; a retry of the same request returns the stored
 * response, a retry with different details is refused. Failed mutations aren't recorded, so they can
 * be retried after the user fixes them.
 */
export class IdempotencyStore {
  async runOnce<T>(
    user: UserDoc,
    key: string,
    print: string,
    mutation: (session: ClientSession) => Promise<OperationResult<T>>,
  ): Promise<OperationResult<T> & { replayed: boolean }> {
    const previous = await this.stored<T>(user, key, print);
    if (previous) return previous;

    try {
      const result = await mongoose.connection.transaction(async (session) => {
        const outcome = await mutation(session);
        await OperationModel.create(
          [
            {
              userId: user._id,
              key,
              fingerprint: print,
              status: outcome.status,
              response: outcome.body,
            },
          ],
          { session },
        );
        return outcome;
      });
      return { ...result, replayed: false };
    } catch (err) {
      // Two copies of the same request raced; the other one committed first.
      if (isDuplicateKey(err)) {
        const winner = await this.stored<T>(user, key, print);
        if (winner) return winner;
      }
      throw err;
    }
  }

  private async stored<T>(user: UserDoc, key: string, print: string) {
    const op = await OperationModel.findOne({ userId: user._id, key }).lean();
    if (!op) return null;
    if (op.fingerprint !== print) {
      throw new HttpError(
        409,
        'idempotency_mismatch',
        'This change was already sent with different details',
      );
    }
    return { status: op.status, body: op.response as T, replayed: true };
  }
}
