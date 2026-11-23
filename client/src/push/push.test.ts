import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../api/http';
import { disablePush, enablePush, pushState } from './push';

const endpoint = 'https://fcm.googleapis.com/fcm/send/device-1';
const keys = { p256dh: 'p256', auth: 'auth' };

function stubBrowser(permission: NotificationPermission) {
  let subscription: {
    endpoint: string;
    toJSON(): unknown;
    unsubscribe: () => Promise<boolean>;
  } | null = null;
  const pushManager = {
    getSubscription: vi.fn(async () => subscription),
    subscribe: vi.fn(async () => {
      subscription = {
        endpoint,
        toJSON: () => ({ endpoint, keys }),
        unsubscribe: vi.fn(async () => {
          subscription = null;
          return true;
        }),
      };
      return subscription;
    }),
  };
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    permission,
    requestPermission: vi.fn(async () => permission),
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn(async () => ({ pushManager })) },
  });
  return pushManager;
}

function fakeServer() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const path = String(url).replace('/api', '');
    calls.push({
      method: init.method ?? 'GET',
      path,
      body: init.body && JSON.parse(String(init.body)),
    });
    if (path === '/push/public-key') {
      return new Response(
        JSON.stringify({
          publicKey:
            'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
    return new Response(null, {
      status: path === '/push/subscriptions' && init.method === 'POST' ? 201 : 204,
    });
  });
  return { client: new HttpClient('/api', fetchImpl as typeof fetch), calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('push notifications', () => {
  it('subscribes with the server key and registers the device', async () => {
    const pushManager = stubBrowser('granted');
    const { client, calls } = fakeServer();

    expect(await enablePush(client)).toBe('on');
    const [{ applicationServerKey }] = pushManager.subscribe.mock.calls[0] as unknown as [
      { applicationServerKey: Uint8Array },
    ];
    expect(applicationServerKey).toBeInstanceOf(Uint8Array);
    expect(applicationServerKey).toHaveLength(65);
    expect(calls.at(-1)).toEqual({
      method: 'POST',
      path: '/push/subscriptions',
      body: { endpoint, keys },
    });
    expect(await pushState()).toBe('on');
  });

  it('replaces a subscription another person left on this phone instead of reusing it', async () => {
    const pushManager = stubBrowser('granted');
    const { client } = fakeServer();
    await enablePush(client);
    const left = await pushManager.getSubscription();

    await enablePush(client);
    expect(left!.unsubscribe).toHaveBeenCalled();
    expect(pushManager.subscribe).toHaveBeenCalledTimes(2);
  });

  it('never waits forever when there is no service worker yet (sign-out must not hang)', async () => {
    stubBrowser('granted');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(() => {}), getRegistration: vi.fn(async () => undefined) },
    });
    const { client, calls } = fakeServer();
    expect(await pushState()).toBe('off');
    await disablePush(client);
    expect(calls).toHaveLength(0);
    await expect(enablePush(client)).rejects.toThrow('still setting up');
  });

  it('does not stay subscribed when the server refuses the registration', async () => {
    stubBrowser('granted');
    const client = new HttpClient('/api', (async (url: string | URL | Request) =>
      String(url).endsWith('/push/public-key')
        ? new Response(
            JSON.stringify({
              publicKey:
                'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
            }),
            { headers: { 'Content-Type': 'application/json' } },
          )
        : new Response(JSON.stringify({ error: { code: 'internal', message: 'Down' } }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch);

    await expect(enablePush(client)).rejects.toThrow('Down');
    expect(await pushState()).toBe('off');
  });

  it('does not subscribe or call the server when permission is refused', async () => {
    const pushManager = stubBrowser('denied');
    const { client, calls } = fakeServer();
    expect(await enablePush(client)).toBe('blocked');
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('unsubscribes the browser before telling the server, so nothing arrives offline either', async () => {
    stubBrowser('granted');
    const { client, calls } = fakeServer();
    await enablePush(client);
    calls.length = 0;

    await disablePush(client);
    expect(calls).toEqual([{ method: 'DELETE', path: '/push/subscriptions', body: { endpoint } }]);
    expect(await pushState()).toBe('off');
  });
});
