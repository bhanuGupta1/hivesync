import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { OutboxModel } from '../src/modules/notifications/outboxModel.js';
import { deliverDueEvents, retryDelayMs } from '../src/modules/notifications/worker.js';
import type { PushSender } from '../src/modules/push/sender.js';
import { PushSubscriptionModel } from '../src/modules/push/subscriptionModel.js';
import { SEED, signIn, useTestEnv, writeHeaders, type SignedIn } from './helpers.js';

const env = useTestEnv();
const notice = SEED.notices.k3Published.toString();
const grantDevice = 'https://fcm.googleapis.com/fcm/send/grant-phone';
const keys = {
  p256dh: 'BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU',
  auth: 'AAAAAAAAAAAAAAAAAAAAAA',
};

async function subscribe(s: SignedIn, endpoint: string) {
  await s.agent
    .post('/api/push/subscriptions')
    .set(writeHeaders(s))
    .send({ endpoint, keys })
    .expect(201);
}

/** Aroha acknowledges the published notice, which queues a push for Grant's business. */
async function acknowledge() {
  const aroha = await signIn(env, SEED.users.aroha.email);
  await aroha.agent
    .post(`/api/notices/${notice}/acknowledge`)
    .set(writeHeaders(aroha))
    .send({ revision: 1 })
    .expect(200);
  // New events are due at wall-clock time; bring the test clock up to it.
  env.clock.set(new Date(Date.now() + 1_000));
}

const deps = (sender: PushSender = env.push) => ({
  sender,
  clock: env.clock,
  logger: createLogger('silent'),
});

describe('notification worker', () => {
  it("delivers an event to the recipients' devices with generic lock-screen text", async () => {
    await subscribe(await signIn(env, SEED.users.grant.email), grantDevice);
    await acknowledge();

    expect(await deliverDueEvents(deps())).toBe(1);
    expect(env.push.sent).toEqual([
      {
        endpoint: grantDevice,
        message: expect.objectContaining({
          title: 'Spray notice acknowledged',
          url: `/notices/${notice}`,
        }),
      },
    ]);
    // Spray details stay inside the signed-in app, never on the lock screen.
    expect(env.push.sent[0]!.message.body).not.toMatch(/Spirotetramat/);
    const event = await OutboxModel.findOne({ type: 'notice.acknowledged' }).lean();
    expect(event?.sentAt).toBeInstanceOf(Date);
    expect(await deliverDueEvents(deps())).toBe(0);
  });

  it('forgets a subscription the push service says is gone', async () => {
    await subscribe(await signIn(env, SEED.users.grant.email), grantDevice);
    env.push.goneEndpoints.add(grantDevice);
    await acknowledge();

    await deliverDueEvents(deps());
    expect(await PushSubscriptionModel.countDocuments({ endpoint: grantDevice })).toBe(0);
  });

  it('still reaches the other devices when one of them fails', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const brokenPhone = 'https://fcm.googleapis.com/fcm/send/broken-phone';
    await subscribe(grant, brokenPhone);
    await subscribe(grant, grantDevice);
    await acknowledge();
    const reached: string[] = [];
    const sender: PushSender = {
      enabled: true,
      send: async (sub) => {
        if (sub.endpoint === brokenPhone) throw new Error('payload could not be encrypted');
        reached.push(sub.endpoint);
        return 'sent';
      },
    };

    await deliverDueEvents(deps(sender));
    expect(reached).toEqual([grantDevice]);
    // Something got through, so the event is done rather than re-sent to the working phone.
    const event = await OutboxModel.findOne({ type: 'notice.acknowledged' }).lean();
    expect(event?.sentAt).toBeInstanceOf(Date);
  });

  it('stops without recording anything when another worker has taken the event over', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const secondPhone = 'https://fcm.googleapis.com/fcm/send/second-phone';
    await subscribe(grant, grantDevice);
    await subscribe(grant, secondPhone);
    await acknowledge();
    const reached: string[] = [];
    const sender: PushSender = {
      enabled: true,
      send: async (sub) => {
        reached.push(sub.endpoint);
        // While this send was slow, the lease ran out and another worker claimed the event.
        await OutboxModel.updateOne({}, { $set: { lockedUntil: new Date(Date.now() + 999_000) } });
        return 'sent';
      },
    };

    await deliverDueEvents(deps(sender));
    expect(reached).toHaveLength(1);
    const event = await OutboxModel.findOne({ type: 'notice.acknowledged' }).lean();
    expect(event?.sentAt).toBeNull();
  });

  it('stops when its own lease runs out during a slow send, even before anyone takes over', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    await subscribe(grant, grantDevice);
    await subscribe(grant, 'https://fcm.googleapis.com/fcm/send/second-phone');
    await acknowledge();
    const reached: string[] = [];
    const sender: PushSender = {
      enabled: true,
      send: async (sub) => {
        reached.push(sub.endpoint);
        env.clock.advance(31_000);
        return 'sent';
      },
    };

    await deliverDueEvents(deps(sender), 1);
    expect(reached).toHaveLength(1);
    const event = await OutboxModel.findOne({ type: 'notice.acknowledged' }).lean();
    expect(event?.sentAt).toBeNull();
  });

  it('retries a failed delivery later, with a growing delay', async () => {
    await subscribe(await signIn(env, SEED.users.grant.email), grantDevice);
    await acknowledge();
    const failing: PushSender = {
      enabled: true,
      send: async () => {
        throw new Error('push service unavailable');
      },
    };

    await deliverDueEvents(deps(failing));
    const failed = await OutboxModel.findOne({ type: 'notice.acknowledged' }).lean();
    expect(failed).toMatchObject({
      attempts: 1,
      sentAt: null,
      lastError: 'push service unavailable',
    });
    expect(failed!.nextAttemptAt.getTime() - env.clock.now().getTime()).toBe(retryDelayMs(1));

    // Not due yet, so nothing is sent; once the delay has passed it goes through.
    expect(await deliverDueEvents(deps())).toBe(0);
    env.clock.advance(retryDelayMs(1));
    expect(await deliverDueEvents(deps())).toBe(1);
    expect(env.push.sent).toHaveLength(1);
    expect(retryDelayMs(2)).toBe(2 * retryDelayMs(1));
  });
});
