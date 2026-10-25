import { describe, expect, it } from 'vitest';
import { API_PATH } from './swNavigation';

// Workbox tests the denylist against the URL's pathname plus search.
describe('service worker navigation denylist', () => {
  it.each(['/', '/hives', '/notices/abc', '/settings', '/apiary', '/api-docs'])(
    'lets %s fall back to the app shell',
    (path) => {
      expect(API_PATH.test(path)).toBe(false);
    },
  );

  it.each(['/api', '/api/', '/api/health', '/api/auth/me', '/api?x=1', '/API/auth/me', '/Api'])(
    'never answers %s with the app shell',
    (path) => {
      expect(API_PATH.test(path)).toBe(true);
    },
  );
});
