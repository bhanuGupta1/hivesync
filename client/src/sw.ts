/// <reference lib="webworker" />
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { API_PATH } from './swNavigation';

declare const self: ServiceWorkerGlobalScope;

// The build injects the list of app-shell files here.
precacheAndRoute(self.__WB_MANIFEST);

// App routes fall back to the cached index.html, so deep links open offline. The API never does.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [API_PATH] }),
);

// A new version waits until the page asks it to take over, so a half-filled form is never reloaded.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
