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
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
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

  it('says the server is unreachable, not offline, when the phone has signal', async () => {
    localStorage.setItem('hivesync.lastUser', JSON.stringify({ v: 1, user: grant }));
    const { client } = fakeApi({
      'GET /auth/me': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    renderApp(client);
    expect(await screen.findByRole('heading', { name: 'Kia ora, Grant' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      "Can't reach HiveSync · showing what was saved on this phone",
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
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'HiveSync' })).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /auth/logout')).toBe(true);
  });

  it('checks the session once even though StrictMode mounts twice', async () => {
    const { client, calls } = fakeApi({ 'GET /auth/me': () => json(200, session(grant)) });
    renderApp(client);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(calls.filter((c) => c.key === 'GET /auth/me')).toHaveLength(1);
  });

  it('ignores a session check that finishes after sign-out', async () => {
    const user = userEvent.setup();
    let answerLateCheck: (r: Response) => void = () => {};
    let meCalls = 0;
    const { client } = fakeApi({
      'GET /auth/me': () => {
        meCalls += 1;
        // The first check signs in; the second (from reconnecting) is still pending at sign-out.
        return meCalls === 1
          ? json(200, session(grant))
          : new Promise<Response>((resolve) => (answerLateCheck = resolve));
      },
      'POST /auth/logout': () => new Response(null, { status: 204 }),
      'GET /auth/nonce': () => json(200, { nonce: 'n2', googleClientId: null, devLogin: false }),
    });
    renderApp(client, '/settings');
    const signOutButton = await screen.findByRole('button', { name: 'Sign out' });
    // The connection comes back while signed in; that check is still running when the user signs out.
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(meCalls).toBe(2));
    await user.click(signOutButton);
    expect(await screen.findByRole('heading', { name: 'HiveSync' })).toBeInTheDocument();

    answerLateCheck(json(200, session(grant)));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(localStorage.getItem('hivesync.lastUser')).toBeNull();
  });

  it('discards a cached profile that is not valid and asks to sign in', async () => {
    localStorage.setItem('hivesync.lastUser', JSON.stringify({ v: 1, user: {} }));
    const offline = () => {
      throw new TypeError('Failed to fetch');
    };
    const { client } = fakeApi({ 'GET /auth/me': offline, 'GET /auth/nonce': offline });
    renderApp(client);
    expect(
      await screen.findByText('You need a connection to sign in the first time on this phone.'),
    ).toBeInTheDocument();
    expect(localStorage.getItem('hivesync.lastUser')).toBeNull();
  });

  it('keeps onboarding done even if an older session check answers afterwards', async () => {
    const user = userEvent.setup();
    let answerLateCheck: (r: Response) => void = () => {};
    let meCalls = 0;
    const { client } = fakeApi({
      'GET /auth/me': () => {
        meCalls += 1;
        return meCalls === 1
          ? json(200, session(aroha))
          : new Promise<Response>((resolve) => (answerLateCheck = resolve));
      },
      'PATCH /me': () => json(200, { ...aroha, onboardedAt: '2026-11-04T00:00:00.000Z' }),
    });
    renderApp(client);
    const start = await screen.findByRole('button', { name: 'Get started' });
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(meCalls).toBe(2));
    await user.click(start);
    await screen.findByRole('navigation', { name: 'Main' });

    // The check started before onboarding finished still carries onboardedAt: null.
    answerLateCheck(json(200, session(aroha)));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get started' })).not.toBeInTheDocument();
  });

  it('does not check the session while signing out', async () => {
    const user = userEvent.setup();
    let finishLogout: (r: Response) => void = () => {};
    let meCalls = 0;
    const { client } = fakeApi({
      'GET /auth/me': () => {
        meCalls += 1;
        return json(200, session(grant));
      },
      'POST /auth/logout': () => new Promise<Response>((resolve) => (finishLogout = resolve)),
      'GET /auth/nonce': () => json(200, { nonce: 'n2', googleClientId: null, devLogin: false }),
    });
    renderApp(client, '/settings');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 20));
    expect(meCalls).toBe(1);
    expect(screen.queryByRole('heading', { name: 'HiveSync', level: 1 })).not.toBeInTheDocument();

    finishLogout(new Response(null, { status: 204 }));
    expect(await screen.findByRole('heading', { name: 'HiveSync', level: 1 })).toBeInTheDocument();
  });

  it('keeps onboarding done when a session check starts during the onboarding save', async () => {
    const user = userEvent.setup();
    let finishSave: (r: Response) => void = () => {};
    let answerCheck: (r: Response) => void = () => {};
    let meCalls = 0;
    const { client } = fakeApi({
      'GET /auth/me': () => {
        meCalls += 1;
        return meCalls === 1
          ? json(200, session(aroha))
          : new Promise<Response>((resolve) => (answerCheck = resolve));
      },
      'PATCH /me': () => new Promise<Response>((resolve) => (finishSave = resolve)),
    });
    renderApp(client);
    await user.click(await screen.findByRole('button', { name: 'Get started' }));
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(meCalls).toBe(2));

    finishSave(json(200, { ...aroha, onboardedAt: '2026-11-04T00:00:00.000Z' }));
    await screen.findByRole('navigation', { name: 'Main' });
    answerCheck(json(200, session(aroha)));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Get started' })).not.toBeInTheDocument();
  });

  it('recovers the CSRF token before signing out when the app opened from the cache', async () => {
    const user = userEvent.setup();
    localStorage.setItem('hivesync.lastUser', JSON.stringify({ v: 1, user: grant }));
    let meCalls = 0;
    const { client, calls } = fakeApi({
      'GET /auth/me': () => {
        meCalls += 1;
        if (meCalls === 1) throw new TypeError('Failed to fetch');
        return json(200, { user: grant, csrfToken: 'csrf-recovered' });
      },
      'POST /auth/logout': () => new Response(null, { status: 204 }),
      'GET /auth/nonce': () => json(200, { nonce: 'n2', googleClientId: null, devLogin: false }),
    });
    renderApp(client, '/settings');
    // The server came back but the browser never fired 'online': the bar offers a manual check.
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'HiveSync', level: 1 })).toBeInTheDocument();
    const logout = calls.find((c) => c.key === 'POST /auth/logout')!;
    expect((logout.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-recovered');
  });
});
