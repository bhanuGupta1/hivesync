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
        json(401, { error: { code: 'unauthenticated', message: 'Please sign in' } }),
      'GET /auth/nonce': () => {
        nonceCalls += 1;
        return nonceCalls === 1
          ? json(500, { error: { code: 'internal', message: 'Sign-in is unavailable' } })
          : json(200, { nonce: 'n2', googleClientId: null, devLogin: true });
      },
    });
    expect(await screen.findByText('Sign-in is unavailable')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Demo accounts' })).toBeInTheDocument();
  });

  it('ignores a Google callback from a button rendered for an older nonce', async () => {
    const google = fakeGoogle();
    let nonce = 0;
    const calls = setup(
      {
        'GET /auth/me': () =>
          json(401, { error: { code: 'unauthenticated', message: 'Please sign in' } }),
        'GET /auth/nonce': () =>
          json(200, { nonce: `n${++nonce}`, googleClientId: 'client-id', devLogin: true }),
        'POST /auth/dev-login': () =>
          json(403, { error: { code: 'forbidden', message: 'No active account with that email' } }),
        'POST /auth/google': () => json(200, { user, csrfToken: 'c' } satisfies SessionDto),
      },
      google.load,
    );
    await screen.findByText('Sign in with Google');
    // A failed attempt fetches a new nonce and re-initialises Google with it.
    await userEvent.setup().click(screen.getByRole('button', { name: /Aroha Ngata/ }));
    await screen.findByText('No active account with that email');
    await vi.waitFor(() => expect(google.callbacks.at(-1)?.nonce).toBe('n2'));

    act(() => google.callbacks[0]!.callback({ credential: 'stale-credential-for-n1' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).not.toContain('POST /auth/google');
  });

  it('runs only one sign-in attempt at a time', async () => {
    let answer: (r: Response) => void = () => {};
    const calls = setup({
      'GET /auth/me': () =>
        json(401, { error: { code: 'unauthenticated', message: 'Please sign in' } }),
      'GET /auth/nonce': () => json(200, { nonce: 'n1', googleClientId: null, devLogin: true }),
      'POST /auth/dev-login': () => new Promise<Response>((resolve) => (answer = resolve)),
    });
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /Aroha Ngata/ }));
    // The buttons are disabled while it runs, and the guard holds even if a click gets through.
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
    answer(json(200, { user, csrfToken: 'c' } satisfies SessionDto));
    await vi.waitFor(() =>
      expect(calls.filter((c) => c === 'POST /auth/dev-login')).toHaveLength(1),
    );
  });

  it('asks for one nonce even though StrictMode mounts twice', async () => {
    const calls = setup({
      'GET /auth/me': () =>
        json(401, { error: { code: 'unauthenticated', message: 'Please sign in' } }),
      'GET /auth/nonce': () => json(200, { nonce: 'n1', googleClientId: null, devLogin: true }),
    });
    await screen.findByRole('heading', { name: 'Demo accounts' });
    expect(calls.filter((c) => c === 'GET /auth/nonce')).toHaveLength(1);
  });
});
