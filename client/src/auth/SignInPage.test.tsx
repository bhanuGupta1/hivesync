import type { SessionDto, UserDto } from '@hivesync/shared';
import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../api/http';
import { AuthProvider } from './AuthContext';
import type { GoogleId } from './googleIdentity';
import { SignInPage } from './SignInPage';

const user: UserDto = {
  id: 'u1',
  email: 'aroha@kauri.test',
  name: 'Aroha Ngata',
  role: 'beekeeper',
  businessId: 'b1',
  businessName: 'Kauri Pollination Ltd',
  onboardedAt: null,
};
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** A fake Google Identity Services that remembers each initialize() callback, like the real global. */
function fakeGoogle() {
  const callbacks: { nonce: string; callback: (r: { credential: string }) => void }[] = [];
  const google: GoogleId = {
    initialize: ({ nonce, callback }) => callbacks.push({ nonce, callback }),
    renderButton: (parent) =>
      parent.append(
        Object.assign(document.createElement('button'), { textContent: 'Sign in with Google' }),
      ),
  };
  return { load: async () => google, callbacks };
}

function setup(
  routes: Record<string, (init: RequestInit) => Response | Promise<Response>>,
  loadGoogle = fakeGoogle().load,
) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${String(url).replace('/api', '')}`;
    calls.push(key);
    const handler = routes[key];
    if (!handler) throw new Error(`No fake route for ${key}`);
    return handler(init);
  });
  const client = new HttpClient('/api', fetchImpl as typeof fetch);
  render(
    <StrictMode>
      <AuthProvider client={client}>
        <SignInPage loadGoogle={loadGoogle} />
      </AuthProvider>
    </StrictMode>,
  );
  return calls;
}

describe('SignInPage', () => {
  it('offers a retry when the sign-in options fail to load', async () => {
    const u = userEvent.setup();
    let nonceCalls = 0;
    setup({
      'GET /auth/me': () =>
