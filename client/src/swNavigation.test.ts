import { describe, expect, it } from 'vitest';
import { API_PATH, notificationTarget } from './swNavigation';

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

describe('notification target', () => {
  const origin = 'https://hivesync.example';

  it('opens the path the server sent, inside the app', () => {
    expect(notificationTarget('/notices/64c000000000000000000001', origin)).toBe(
      `${origin}/notices/64c000000000000000000001`,
    );
  });

  it.each([
    'https://evil.example/phish',
    '//evil.example/phish',
    'javascript:alert(1)',
    '/api/auth/logout',
    undefined,
    42,
  ])('opens Home instead of %s', (url) => {
    expect(notificationTarget(url, origin)).toBe(`${origin}/`);
  });
});
