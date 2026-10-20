import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import type { AppContext } from '../src/context.js';
import { createLogger } from '../src/lib/logger.js';
import type { GoogleIdentity, GoogleVerifier } from '../src/modules/auth/google.js';
import { GoogleTokenError } from '../src/modules/auth/google.js';
import { createTokenService } from '../src/modules/auth/tokens.js';
import { MemoryPushSender } from '../src/modules/push/sender.js';
import { seedDatabase, SEED } from '../src/seed/seed.js';

export { SEED };
export const CLIENT_ORIGIN = 'http://localhost:5173';
/** Monday 12 October 2026, 9:00 am in Auckland (NZDT, UTC+13). */
export const START = new Date('2026-10-11T20:00:00.000Z');

export class TestClock {
  current = new Date(START);
  now = () => new Date(this.current);
  set(date: Date) {
    this.current = new Date(date);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** Google stand-in: a credential is the JSON of the identity Google would return. */
export class FakeGoogle implements GoogleVerifier {
  async verify(credential: string): Promise<GoogleIdentity> {
    try {
      return JSON.parse(credential) as GoogleIdentity;
    } catch {
      throw new GoogleTokenError('Google could not verify this sign-in');
    }
  }
  static credential(identity: Partial<GoogleIdentity> & { sub: string; email: string; nonce?: string }) {
    return JSON.stringify({ emailVerified: true, name: identity.email, ...identity }).padEnd(24, ' ');
  }
}

export interface TestEnv {
  app: ReturnType<typeof createApp>;
  ctx: AppContext;
  clock: TestClock;
  push: MemoryPushSender;
}

/**
 * Gives each test file its own database on the shared replica set, freshly seeded before every
 * test, and an app wired with a controllable clock, fake Google and in-memory push.
 */
export function useTestEnv(): TestEnv {
  const env = {} as TestEnv;

