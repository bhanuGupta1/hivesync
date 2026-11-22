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
    value: { ready: Promise.resolve({ pushManager }) },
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
