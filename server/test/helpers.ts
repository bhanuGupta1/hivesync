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
  static credential(
    identity: Partial<GoogleIdentity> & { sub: string; email: string; nonce?: string },
  ) {
    // Seeded users stand for Workspace accounts, so Google is authoritative for their domain.
    const hostedDomain = identity.email.split('@')[1] ?? null;
    return JSON.stringify({
      emailVerified: true,
      hostedDomain,
      name: identity.email,
      ...identity,
    }).padEnd(24, ' ');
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

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      MONGODB_URI: inject('mongoUri'),
      CLIENT_ORIGINS: CLIENT_ORIGIN,
      SESSION_SECRET: 'test-session-secret-that-is-long-enough-123',
      CSRF_SECRET: 'test-csrf-secret-that-is-different-and-long-456',
      GOOGLE_CLIENT_ID: 'test-client-id',
      ENABLE_DEV_LOGIN: 'true',
      LOG_LEVEL: 'silent',
    });
    await mongoose.connect(inject('mongoUri'), { dbName: `test-${randomUUID()}` });
    await mongoose.connection.syncIndexes();
    env.clock = new TestClock();
    env.push = new MemoryPushSender();
    env.ctx = {
      config,
      logger: createLogger('silent'),
      clock: env.clock,
      tokens: createTokenService(
        { sessionSecret: config.SESSION_SECRET, csrfSecret: config.CSRF_SECRET },
        env.clock,
      ),
      google: new FakeGoogle(),
      push: env.push,
    };
    env.app = createApp(env.ctx);
  });

  beforeEach(async () => {
    env.clock.set(START);
    env.push.sent.length = 0;
    env.push.goneEndpoints.clear();
    await seedDatabase({ now: START });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  return env;
}

export interface SignedIn {
  agent: ReturnType<typeof request.agent>;
  csrf: string;
}

export async function signIn(env: TestEnv, email: string): Promise<SignedIn> {
  const agent = request.agent(env.app);
  const res = await agent
    .post('/api/auth/dev-login')
    .set('Origin', CLIENT_ORIGIN)
    .send({ email })
    .expect(200);
  return { agent, csrf: res.body.csrfToken as string };
}

/** Headers every browser write carries: our origin and the session's CSRF token. */
export function writeHeaders(session: SignedIn, extra: Record<string, string> = {}) {
  return { Origin: CLIENT_ORIGIN, 'X-CSRF-Token': session.csrf, ...extra };
}

export const hoursFromStart = (h: number) =>
  new Date(START.getTime() + h * 3_600_000).toISOString();
export const key = () => randomUUID();
