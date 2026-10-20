import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UserModel } from '../src/modules/users/model.js';
import { CLIENT_ORIGIN, FakeGoogle, SEED, signIn, useTestEnv, writeHeaders } from './helpers.js';

const env = useTestEnv();

async function googleSignIn(identity: { sub: string; email: string; emailVerified?: boolean }, nonceOverride?: string) {
  const agent = request.agent(env.app);
  const nonceRes = await agent.get('/api/auth/nonce').expect(200);
  const nonce = nonceOverride ?? (nonceRes.body.nonce as string);
  const res = await agent
    .post('/api/auth/google')
    .set('Origin', CLIENT_ORIGIN)
    .send({ credential: FakeGoogle.credential({ ...identity, nonce }) });
  return { agent, res };
}

describe('Google sign-in', () => {
  it('signs in a pre-registered user and links their Google account', async () => {
    const { agent, res } = await googleSignIn({ sub: 'google-aroha', email: SEED.users.aroha.email });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: 'Aroha Ngata', role: 'beekeeper', businessName: 'Kauri Pollination Ltd' });
    expect(res.body.csrfToken).toEqual(expect.any(String));
    expect(String(res.headers['set-cookie'])).toMatch(/hs_session=.*HttpOnly/i);

    const linked = await UserModel.findById(SEED.users.aroha.id);
    expect(linked?.googleSub).toBe('google-aroha');
    await agent.get('/api/auth/me').expect(200);
  });

  it('never moves an existing Google link to a different Google account', async () => {
    await googleSignIn({ sub: 'google-aroha', email: SEED.users.aroha.email });
    const { res } = await googleSignIn({ sub: 'attacker-sub', email: SEED.users.aroha.email });
    expect(res.status).toBe(403);
    expect((await UserModel.findById(SEED.users.aroha.id))?.googleSub).toBe('google-aroha');
  });

  it('signs in by Google subject once linked, even if the email changes', async () => {
    await googleSignIn({ sub: 'google-grant', email: SEED.users.grant.email });
    const { res } = await googleSignIn({ sub: 'google-grant', email: 'grant.new@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Grant Mitchell');
  });

  it('refuses Google accounts that are not registered', async () => {
    const { res } = await googleSignIn({ sub: 'stranger', email: 'stranger@example.com' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('refuses unverified Google emails', async () => {
    const { res } = await googleSignIn({ sub: 'x', email: SEED.users.aroha.email, emailVerified: false });
    expect(res.status).toBe(403);
  });

  it('refuses a token whose nonce does not match this browser (login CSRF)', async () => {
    const { res } = await googleSignIn({ sub: 'google-aroha', email: SEED.users.aroha.email }, 'someone-elses-nonce');
    expect(res.status).toBe(400);
  });

  it('refuses sign-in without the nonce cookie', async () => {
    const res = await request(env.app)
      .post('/api/auth/google')
      .set('Origin', CLIENT_ORIGIN)
      .send({ credential: FakeGoogle.credential({ sub: 'g', email: SEED.users.aroha.email, nonce: 'n' }) });
    expect(res.status).toBe(400);
  });

  it('refuses a nonce that has expired', async () => {
    const agent = request.agent(env.app);
    const { body } = await agent.get('/api/auth/nonce');
    env.clock.advance(6 * 60 * 1000);
    const res = await agent
      .post('/api/auth/google')
      .set('Origin', CLIENT_ORIGIN)
      .send({ credential: FakeGoogle.credential({ sub: 'g', email: SEED.users.aroha.email, nonce: body.nonce }) });
    expect(res.status).toBe(400);
  });

  it('refuses sign-in requests from another website', async () => {
    const res = await request(env.app)
      .post('/api/auth/google')
      .set('Origin', 'https://evil.example')
      .send({ credential: 'x'.repeat(30) });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('csrf_failed');
  });
});

describe('sessions', () => {
  it('returns the current user and a CSRF token', async () => {
    const { agent } = await signIn(env, SEED.users.grant.email);
    const res = await agent.get('/api/auth/me').expect(200);
    expect(res.body.user.role).toBe('orchardManager');
    expect(res.body.csrfToken).toEqual(expect.any(String));
  });

  it('requires a session for protected routes', async () => {
    const res = await request(env.app).get('/api/placements');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthenticated');
  });

  it('rejects a tampered session token', async () => {
    const res = await request(env.app).get('/api/placements').set('Cookie', 'hs_session=eyJhbGciOiJub25lIn0.e30.');
    expect(res.status).toBe(401);
  });

  it('ends the session on logout so the old cookie stops working', async () => {
    const session = await signIn(env, SEED.users.aroha.email);
    const cookie = (await session.agent.get('/api/auth/me')).request.cookies;
    expect(cookie).toBeTruthy();
    await session.agent.post('/api/auth/logout').set(writeHeaders(session)).expect(204);
    await session.agent.get('/api/auth/me').expect(401);
  });

  it('expires sessions after eight hours', async () => {
    const { agent } = await signIn(env, SEED.users.aroha.email);
    env.clock.advance(8 * 60 * 60 * 1000 + 1000);
    await agent.get('/api/auth/me').expect(401);
  });
