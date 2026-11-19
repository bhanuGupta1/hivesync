import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint } from '../src/modules/push/routes.js';
import { SEED, signIn, useTestEnv, writeHeaders, type SignedIn } from './helpers.js';

const env = useTestEnv();
const keys = {
  p256dh: 'BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU',
  auth: 'AAAAAAAAAAAAAAAAAAAAAA',
};
const endpoint = 'https://fcm.googleapis.com/fcm/send/device-1';

function subscribe(s: SignedIn, url = endpoint) {
  return s.agent.post('/api/push/subscriptions').set(writeHeaders(s)).send({ endpoint: url, keys });
}

describe('push subscriptions', () => {
  it('registers a device on a known push service', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    expect((await subscribe(aroha)).status).toBe(201);
    // Registering the same device again is harmless.
    expect((await subscribe(aroha)).status).toBe(201);
  });

  it('refuses endpoints the server should never call', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await subscribe(aroha, 'https://evil.example/collect');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
  });

  it('refuses a key that has the right shape but is not a point on the P-256 curve', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .post('/api/push/subscriptions')
      .set(writeHeaders(aroha))
      .send({ endpoint, keys: { ...keys, p256dh: 'B' + 'A'.repeat(86) } });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: 'keys.p256dh', message: 'Invalid push key' }]);
  });

  it("does not let another account take over a device's endpoint", async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const sam = await signIn(env, SEED.users.sam.email);
    await subscribe(aroha);
    const res = await subscribe(sam);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('lets only one account claim a device when two register at once', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const sam = await signIn(env, SEED.users.sam.email);
    const statuses = (await Promise.all([subscribe(aroha), subscribe(sam)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 403]);
  });

  it("only removes the caller's own subscription", async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const sam = await signIn(env, SEED.users.sam.email);
    await subscribe(aroha);
    await sam.agent.delete('/api/push/subscriptions').set(writeHeaders(sam)).send({ endpoint });
    // Still Aroha's: Sam can't register it, so it wasn't deleted.
    expect((await subscribe(sam)).status).toBe(403);
  });
});

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/x',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/x',
    'https://db5p.notify.windows.com/w/?token=x',
  ])('allows %s', (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    'http://fcm.googleapis.com/fcm/send/x',
    'https://fcm.googleapis.com.evil.example/x',
    'https://user:pass@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://169.254.169.254/latest/meta-data',
    'not a url',
  ])('refuses %s', (url) => expect(isAllowedPushEndpoint(url)).toBe(false));
});
