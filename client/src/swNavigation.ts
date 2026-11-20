/**
 * Navigations the service worker must never answer with the cached app shell: the API, in any
 * letter case (Express matches routes case-insensitively), with or without a trailing part.
 */
export const API_PATH = /^\/api(?:[/?#]|$)/i;

/**
 * The page a tapped notification opens. Only a path inside this app is accepted, so a push
 * payload can never send the person to another site; anything else opens Home.
 */
export function notificationTarget(url: unknown, origin: string): string {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return `${origin}/`;
  const target = new URL(url, origin);
  return target.origin === origin && !API_PATH.test(target.pathname) ? target.href : `${origin}/`;
}

interface WindowTab {
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}

/** What the click handler needs from the service worker's `clients`. */
export interface WindowClients {
  matchAll(options: { type: 'window' }): Promise<readonly WindowTab[]>;
  openWindow(url: string): Promise<unknown>;
}

/** Shows the notification's page: in an open HiveSync tab if there is one, else a new window. */
export async function openNotificationTarget(clients: WindowClients, url: unknown, origin: string) {
  const target = notificationTarget(url, origin);
  const [tab] = await clients.matchAll({ type: 'window' });
  if (tab) {
    await tab.focus();
    await tab.navigate(target);
  } else {
    await clients.openWindow(target);
  }
}
