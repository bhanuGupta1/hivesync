import { describe, expect, it } from 'vitest';
import { API_PATH, notificationTarget, openNotificationTarget } from './swNavigation';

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

describe('tapping a notification', () => {
  const origin = 'https://hivesync.example';
  const fakeClients = (
    tabs: { focus: () => Promise<unknown>; navigate: (url: string) => Promise<unknown> }[],
  ) => {
    const opened: string[] = [];
    return {
      opened,
      clients: {
        matchAll: async () => tabs,
        openWindow: async (url: string) => opened.push(url),
      },
    };
  };

  it('focuses an open HiveSync tab and takes it to the notice', async () => {
    const calls: string[] = [];
    const tab = {
      focus: async () => calls.push('focus'),
      navigate: async (url: string) => calls.push(`navigate ${url}`),
    };
    const { clients, opened } = fakeClients([tab]);
    await openNotificationTarget(clients, '/notices/64c000000000000000000001', origin);
    expect(calls).toEqual(['focus', `navigate ${origin}/notices/64c000000000000000000001`]);
    expect(opened).toEqual([]);
  });

  it('opens a new window when no tab is open, and never leaves the app', async () => {
    const { clients, opened } = fakeClients([]);
    await openNotificationTarget(clients, 'https://evil.example/phish', origin);
    expect(opened).toEqual([`${origin}/`]);
  });
});
