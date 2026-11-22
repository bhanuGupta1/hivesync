import { Router } from 'express';
import { pushSubscriptionSchema, pushUnsubscribeSchema } from '@hivesync/shared';
import type { AppContext } from '../../context.js';
import { forbidden, validationFailed } from '../../lib/errors.js';
import { currentUser } from '../../middleware/security.js';
import { parse } from '../../middleware/validate.js';
import { PushSubscriptionModel } from './subscriptionModel.js';

/** Browser push services the server is willing to call. Anything else could be used to make the
 * server send requests to arbitrary hosts. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    PUSH_HOSTS.some((h) => h.test(url.hostname))
  );
}

export function pushRoutes(ctx: AppContext) {
  const router = Router();

  router.get('/public-key', (_req, res) => {
    res.json({ publicKey: ctx.config.VAPID_PUBLIC_KEY || null });
  });

  router.post('/subscriptions', async (req, res) => {
    const input = parse(pushSubscriptionSchema, req.body);
    if (!isAllowedPushEndpoint(input.endpoint)) {
      throw validationFailed([{ path: 'endpoint', message: 'Unsupported push service' }]);
    }
    const user = currentUser(req);
    // A device's endpoint belongs to one account. Matching on endpoint and user in the same write
    // means another account's row is never updated: the upsert hits the unique endpoint index.
    try {
      await PushSubscriptionModel.updateOne(
        { endpoint: input.endpoint, userId: user._id },
        { $set: { keys: input.keys } },
        { upsert: true },
      );
    } catch (err) {
      if ((err as { code?: number }).code === 11000)
        throw forbidden('This device is registered to another account');
      throw err;
    }
    res.status(201).json({ subscribed: true });
  });

  router.delete('/subscriptions', async (req, res) => {
    const { endpoint } = parse(pushUnsubscribeSchema, req.body);
    await PushSubscriptionModel.deleteOne({ endpoint, userId: currentUser(req)._id });
    res.status(204).end();
  });

  return router;
}
