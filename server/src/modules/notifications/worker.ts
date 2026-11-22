import type { Clock } from '../../lib/clock.js';
import type { Logger } from '../../lib/logger.js';
import { PushSubscriptionModel } from '../push/subscriptionModel.js';
import type { PushSender } from '../push/sender.js';
import { handlers } from './handlers.js';
import { OutboxModel, type EventType } from './outboxModel.js';

const LOCK_MS = 30_000;

/** What may be logged about a failed send: push errors can carry the device endpoint and the push
 * service's response headers, which should not reach the logs. */
function pushFailure(err: unknown) {
  const statusCode = (err as { statusCode?: unknown }).statusCode;
  return {
    statusCode: typeof statusCode === 'number' ? statusCode : undefined,
    message: err instanceof Error ? err.message.slice(0, 200) : 'unknown error',
  };
}

/** Another worker took the event over after this one's lease ran out: stop without recording. */
class LostClaim extends Error {}
const MAX_ATTEMPTS = 6;

/** Retry delays grow 30 s, 1 min, 2 min ... capped at 30 min. */
export function retryDelayMs(attempts: number) {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 30 * 60_000);
}

/** Claims due outbox events one at a time and delivers them. Returns how many it processed. */
export async function deliverDueEvents(
  deps: { sender: PushSender; clock: Clock; logger: Logger },
  limit = 20,
) {
  let processed = 0;
  for (; processed < limit; processed++) {
    const now = deps.clock.now();
    const event = await OutboxModel.findOneAndUpdate(
      {
        sentAt: null,
        nextAttemptAt: { $lte: now },
        attempts: { $lt: MAX_ATTEMPTS },
        $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
      },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
      { sort: { nextAttemptAt: 1 }, returnDocument: 'after' },
    );
    if (!event) break;
    // The lease is the claim: renewed before each send and required when recording the outcome, so
    // a worker whose lease ran out (and was reclaimed by another) can never overwrite the result.
    let claim = event.lockedUntil!;
    const renew = async () => {
      // A lease that has run out is lost even if nobody has taken the event yet.
      if (claim <= deps.clock.now()) throw new LostClaim();
      const next = new Date(deps.clock.now().getTime() + LOCK_MS);
      const res = await OutboxModel.updateOne(
        { _id: event._id, lockedUntil: claim },
        { $set: { lockedUntil: next } },
      );
      if (res.modifiedCount === 0) throw new LostClaim();
      claim = next;
    };

    try {
      const handler = handlers[event.type as EventType] as (
        p: unknown,
      ) => ReturnType<(typeof handlers)[EventType]>;
      const delivery = await handler(event.payload);
      if (claim <= deps.clock.now()) throw new LostClaim();
      if (delivery && deps.sender.enabled && delivery.userIds.length > 0) {
        const subscriptions = await PushSubscriptionModel.find({
          userId: { $in: delivery.userIds },
        }).lean();
        // One broken device must not stop the others. The event is only retried when nothing got
        // through, so devices that already received it are not sent it twice.
        let delivered = 0;
        let firstError: unknown = null;
        for (const sub of subscriptions) {
          if (!sub.keys) continue;
          await renew();
          try {
            const outcome = await deps.sender.send(
              { endpoint: sub.endpoint, keys: sub.keys },
              delivery.message,
            );
            if (outcome === 'gone') await PushSubscriptionModel.deleteOne({ _id: sub._id });
            else delivered += 1;
          } catch (err) {
            if (err instanceof LostClaim) throw err;
            firstError ??= err;
            deps.logger.warn(
              { failure: pushFailure(err), eventId: event.id, subscriptionId: sub._id.toString() },
              'push to one device failed',
            );
          }
        }
        if (firstError && delivered === 0) throw firstError;
      }
      // Matching the claim is enough: a takeover changes lockedUntil, so this then matches nothing.
      // If nobody took over, recording "sent" (even late) is what stops a second delivery.
      await OutboxModel.updateOne(
        { _id: event._id, lockedUntil: claim },
        { $set: { sentAt: deps.clock.now(), lockedUntil: null, lastError: null } },
      );
    } catch (err) {
      if (err instanceof LostClaim) {
        deps.logger.info({ eventId: event.id }, 'notification taken over by another worker');
        continue;
      }
      deps.logger.warn(
        { failure: pushFailure(err), eventId: event.id, type: event.type },
        'notification delivery failed',
      );
      await OutboxModel.updateOne(
        { _id: event._id, lockedUntil: claim },
        {
          $set: {
            lockedUntil: null,
            lastError: err instanceof Error ? err.message.slice(0, 300) : 'unknown error',
            nextAttemptAt: new Date(deps.clock.now().getTime() + retryDelayMs(event.attempts)),
          },
        },
      );
    }
  }
  return processed;
}

export function startNotificationWorker(
  deps: { sender: PushSender; clock: Clock; logger: Logger },
  intervalMs = 2000,
) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await deliverDueEvents(deps);
    } catch (err) {
      deps.logger.error({ err }, 'notification worker failed');
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
