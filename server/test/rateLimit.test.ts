import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { CLIENT_ORIGIN, SEED, useTestEnv } from './helpers.js';

const env = useTestEnv();

/** The same app with the development config, where the write limiter is switched on. */
function liveApp() {
  return createApp({ ...env.ctx, config: { ...env.ctx.config, NODE_ENV: 'development' } });
}

async function signInTo(app: ReturnType<typeof createApp>, email: string) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/dev-login')
    .set('Origin', CLIENT_ORIGIN)
    .send({ email })
    .expect(200);
  const headers = { Origin: CLIENT_ORIGIN, 'X-CSRF-Token': res.body.csrfToken as string };
  const write = () => agent.patch('/api/me').set(headers).send({ onboarded: true });
  return { agent, write };
}

describe('write rate limit', () => {
  it('refuses the 601st write in 15 minutes with 429, per user, and leaves reads alone', async () => {
    const app = liveApp();
    const aroha = await signInTo(app, SEED.users.aroha.email);

    for (let i = 0; i < 600; i++) expect((await aroha.write()).status).toBe(200);
    const refused = await aroha.write();
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('rate_limited');
    expect(refused.headers['ratelimit-policy']).toContain('600');

    // Reading still works, and another person's writes are counted separately.
    await aroha.agent.get('/api/auth/me').expect(200);
    const sam = await signInTo(app, SEED.users.sam.email);
    expect((await sam.write()).status).toBe(200);
  }, 60_000);
});
