/// <reference lib="webworker" />
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { API_PATH, notificationTarget } from './swNavigation';

declare const self: ServiceWorkerGlobalScope;

// The build injects the list of app-shell files here.
precacheAndRoute(self.__WB_MANIFEST);

// App routes fall back to the cached index.html, so deep links open offline. The API never does.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [API_PATH] }),
);

// The server only sends a generic title and body (no spray details on the lock screen) and the
// path to open. A tag replaces an older notification about the same record.
self.addEventListener('push', (event) => {
  let message: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Not JSON: still show something, because a push that shows nothing can get the site's
    // notification permission revoked by the browser.
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? 'HiveSync', {
      body: message.body,
      tag: message.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: message.url },
    }),
  );
});

// Tapping a notification reuses an open HiveSync tab (navigate only works on tabs this worker
// controls, which matchAll returns by default).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = notificationTarget(
    (event.notification.data as { url?: unknown } | null)?.url,
    self.location.origin,
  );
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window' });
      const tab = tabs[0];
      if (tab) {
        await tab.focus();
        await tab.navigate(target);
      } else {
        await self.clients.openWindow(target);
      }
    })(),
  );
});

// A new version waits until the page asks it to take over, so a half-filled form is never reloaded.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
