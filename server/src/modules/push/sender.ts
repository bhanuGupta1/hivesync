import webpush from 'web-push';

export interface PushMessage {
  title: string;
  body: string;
  /** Same-origin path the notification opens. */
  url: string;
  tag: string;
}

export interface StoredSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type SendOutcome = 'sent' | 'gone';

/** Adapter: the notification code depends on this interface, not on the web-push library. */
export interface PushSender {
  readonly enabled: boolean;
  send(subscription: StoredSubscription, message: PushMessage): Promise<SendOutcome>;
}

export class WebPushSender implements PushSender {
  readonly enabled: boolean;

  constructor(vapid: { publicKey: string; privateKey: string; subject: string }) {
    this.enabled = Boolean(vapid.publicKey && vapid.privateKey);
    if (this.enabled) webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  }

  async send(subscription: StoredSubscription, message: PushMessage): Promise<SendOutcome> {
    try {
      // web-push encrypts the payload with the subscription keys and signs the request with VAPID.
      await webpush.sendNotification(subscription, JSON.stringify(message), {
        TTL: 60 * 60 * 24,
        urgency: 'high',
        // Bounded, so one slow push service cannot outlast the worker's lease on the event.
        timeout: 10_000,
      });
      return 'sent';
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      throw err;
    }
  }
}

/** Records messages instead of sending them; used by tests and local runs without VAPID keys. */
export class MemoryPushSender implements PushSender {
  readonly enabled = true;
  readonly sent: { endpoint: string; message: PushMessage }[] = [];
  readonly goneEndpoints = new Set<string>();

  async send(subscription: StoredSubscription, message: PushMessage): Promise<SendOutcome> {
    if (this.goneEndpoints.has(subscription.endpoint)) return 'gone';
    this.sent.push({ endpoint: subscription.endpoint, message });
    return 'sent';
  }
}
