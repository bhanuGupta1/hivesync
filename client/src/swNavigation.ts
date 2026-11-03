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
