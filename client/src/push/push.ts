import type { HttpClient } from '../api/http';

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

/** True when this browser can receive web push at all (iOS only inside an installed app). */
export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/**
 * The service worker's registration, or undefined when there is none yet (the development server,
 * or a first visit still installing). `serviceWorker.ready` would wait forever in that case.
 */
function registration() {
  return navigator.serviceWorker.getRegistration();
}

async function currentSubscription() {
  return (await registration())?.pushManager.getSubscription() ?? null;
}

/** Whether this device gets HiveSync notifications for the signed-in person. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) ? 'on' : 'off';
}

/** VAPID keys are base64url; PushManager wants the raw bytes. */
function keyBytes(base64url: string) {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Asks for permission (only ever from a button press), subscribes this device with the server's
 * public key and registers the subscription for the signed-in person.
 */
export async function enablePush(client: HttpClient): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';

  const { publicKey } = await client.get<{ publicKey: string | null }>('/push/public-key');
  if (!publicKey) throw new Error('Notifications are not set up on this HiveSync server.');
  const worker = await registration();
  if (!worker) {
    throw new Error('HiveSync is still setting up on this device. Reload it once, then try again.');
  }
  // A subscription left on this phone by an earlier user is tied to their account on the server,
  // so always start a fresh one; the server drops the old endpoint the first time it fails.
  await (await worker.pushManager.getSubscription())?.unsubscribe();
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  const { endpoint, keys } = subscription.toJSON();
  try {
    await client.post('/push/subscriptions', { body: { endpoint, keys } });
  } catch (err) {
    // The server didn't record it, so nothing would ever be sent: don't leave the device looking "on".
    await subscription.unsubscribe();
    throw err;
  }
  return 'on';
}

/**
 * Stops notifications on this device. The browser subscription is removed first, so nothing more
 * arrives even if the server can't be reached; the server drops its copy when it next fails.
 */
export async function disablePush(client: HttpClient): Promise<void> {
  if (!pushSupported()) return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await client.delete('/push/subscriptions', { body: { endpoint } });
}
