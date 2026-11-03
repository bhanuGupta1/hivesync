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

    await user.click(await screen.findByRole('button', { name: /Aroha Ngata/ }));
    expect(await screen.findByRole('heading', { name: 'Kia ora, Aroha' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Get started' }));

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Home', 'Hives', 'Notices', 'Settings']);
    // The onboarding write carried the CSRF token from the new session.
    const patch = calls.find((c) => c.key === 'PATCH /me')!;
    expect((patch.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-token');
    expect(screen.getByRole('status')).toHaveTextContent('Everything synced');
  });

  it('gives orchard managers Orchards instead of Hives', async () => {
    const { client } = fakeApi({ 'GET /auth/me': () => json(200, session(grant)) });
    renderApp(client);
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Orchards' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Hives' })).not.toBeInTheDocument();
  });

  it('opens offline from the last signed-in user and says so calmly', async () => {
    localStorage.setItem('hivesync.lastUser', JSON.stringify({ v: 1, user: grant }));
    const { client } = fakeApi({
      'GET /auth/me': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderApp(client);
    expect(await screen.findByRole('heading', { name: 'Kia ora, Grant' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline · showing what was saved on this phone',
    );
  });

  it('asks for a connection when there is no signal and nobody has signed in on this phone', async () => {
    const offline = () => {
      throw new TypeError('Failed to fetch');
    };
    const { client } = fakeApi({ 'GET /auth/me': offline, 'GET /auth/nonce': offline });
    renderApp(client);
    expect(
      await screen.findByText('You need a connection to sign in the first time on this phone.'),
    ).toBeInTheDocument();
  });

  it('drops the cached user when the server says the session has ended', async () => {
    localStorage.setItem('hivesync.lastUser', JSON.stringify({ v: 1, user: grant }));
    const { client } = fakeApi({
      'GET /auth/me': unauthenticated,
      'GET /auth/nonce': () => json(200, { nonce: 'n1', googleClientId: null, devLogin: false }),
    });
    renderApp(client);
    expect(await screen.findByRole('heading', { name: 'HiveSync' })).toBeInTheDocument();
    expect(localStorage.getItem('hivesync.lastUser')).toBeNull();
  });

  it('does not hang on a server error while checking the session', async () => {
    const { client } = fakeApi({
      'GET /auth/me': () => json(503, { error: { code: 'internal', message: 'Database down' } }),
      'GET /auth/nonce': () => json(200, { nonce: 'n1', googleClientId: null, devLogin: true }),
    });
    renderApp(client);
    expect(await screen.findByRole('heading', { name: 'Demo accounts' })).toBeInTheDocument();
  });

  it('signs out from Settings', async () => {
    const user = userEvent.setup();
    const { client, calls } = fakeApi({
      'GET /auth/me': () => json(200, session(grant)),
      'POST /auth/logout': () => new Response(null, { status: 204 }),
      'GET /auth/nonce': () => json(200, { nonce: 'n2', googleClientId: null, devLogin: false }),
    });
    renderApp(client, '/settings');
