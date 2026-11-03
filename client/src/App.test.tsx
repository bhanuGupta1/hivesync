import type { SessionDto, UserDto } from '@hivesync/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { HttpClient } from './api/http';
import { AppRoutes } from './App';
import { AuthProvider } from './auth/AuthContext';

const aroha: UserDto = {
  id: 'u1',
  email: 'aroha@kauri.test',
  name: 'Aroha Ngata',
  role: 'beekeeper',
  businessId: 'b1',
  businessName: 'Kauri Pollination Ltd',
  onboardedAt: null,
};
const grant: UserDto = {
  ...aroha,
  id: 'u4',
  email: 'grant@tepukegold.test',
  name: 'Grant Mitchell',
  role: 'orchardManager',
  businessName: 'Te Puke Gold Orchards',
  onboardedAt: '2026-10-20T00:00:00.000Z',
};

type Handler = (init: RequestInit) => Response | Promise<Response>;

/** A fake /api that answers per "METHOD /path" and records every request. */
function fakeApi(routes: Record<string, Handler>) {
  const calls: { key: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${String(url).replace('/api', '')}`;
    calls.push({ key, init });
    const handler = routes[key];
    if (!handler) throw new Error(`No fake route for ${key}`);
    return handler(init);
  });
  return { client: new HttpClient('/api', fetchImpl as typeof fetch), calls };
}

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const unauthenticated = () =>
  json(401, { error: { code: 'unauthenticated', message: 'Please sign in' } });
const session = (user: UserDto): SessionDto => ({ user, csrfToken: 'csrf-token' });

function renderApp(client: HttpClient, path = '/') {
  return render(
    <StrictMode>
      <AuthProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </StrictMode>,
  );
}

describe('App', () => {
  it('signs in with a demo account, runs onboarding once, then shows the beekeeper app', async () => {
    const user = userEvent.setup();
    const onboarded = { ...aroha, onboardedAt: '2026-11-04T00:00:00.000Z' };
    const { client, calls } = fakeApi({
      'GET /auth/me': unauthenticated,
      'GET /auth/nonce': () => json(200, { nonce: 'n1', googleClientId: null, devLogin: true }),
      'POST /auth/dev-login': () => json(200, session(aroha)),
      'PATCH /me': () => json(200, onboarded),
    });
    renderApp(client);

