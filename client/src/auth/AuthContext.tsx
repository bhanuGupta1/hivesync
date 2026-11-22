import type { SessionDto, UserDto } from '@hivesync/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AuthApi } from '../api/auth';
import { ApiRequestError, http, NetworkError, type HttpClient } from '../api/http';
import { userCache } from './userCache';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  /** `confirmed` is false when the app opened offline from the last signed-in user. */
  | { status: 'signedIn'; user: UserDto; confirmed: boolean };

export interface AuthValue {
  state: AuthState;
  /** The auth endpoints on the same HTTP client as the rest of the app. */
  api: AuthApi;
  /** The HTTP client holding this session's CSRF token; every API call must go through it. */
  client: HttpClient;
  /** Called by the sign-in page once the server has created a session. */
  acceptSession(session: SessionDto): void;
  /**
   * Ends the session on the server and forgets this user on this device. `cleanup` runs only after
   * the server confirmed it (e.g. erasing saved data), so a failed sign-out never loses anything.
   */
  signOut(cleanup?: () => Promise<void>): Promise<void>;
  /** Records that the user finished first-run onboarding. */
  completeOnboarding(): Promise<void>;
  /** Re-checks the session with the server, e.g. when the connection comes back. */
  refresh(): Promise<void>;
  /**
   * Before a write: if the app opened offline from the cached profile, confirms the session first
   * so the write carries a CSRF token. Resolves either way; the write then succeeds or fails cleanly.
   */
  ensureConfirmed(): Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Tabs of this app tell each other about sign-out on this channel. */
const AUTH_CHANNEL = 'hivesync-auth';

/**
 * Owns who is signed in. The session token is an HttpOnly cookie the page cannot read; this only
 * keeps the user's profile (and a copy of it, so the app can open offline after a first sign-in)
 * plus the CSRF token for writes.
 *
 * Every sign-in and sign-out starts a new "generation". A session check that began in an earlier
 * generation is ignored when it finishes, so a slow response can never undo a sign-out or replace
 * a newer sign-in.
 */
export function AuthProvider({
  children,
  client = http,
  api: injectedApi,
}: {
  children: ReactNode;
  client?: HttpClient;
  api?: AuthApi;
}) {
  // One instance per client: a new one each render would re-run the session check in a loop.
  const api = useMemo(() => injectedApi ?? new AuthApi(client), [injectedApi, client]);
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const generation = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);
  // While sign-out runs, session checks wait: their answers would describe the session being ended.
  const signingOut = useRef(false);
  const stateRef = useRef(state);
  // A channel never receives its own messages, so this tab posts on the same one it listens on.
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const startGeneration = () => {
    generation.current += 1;
    inFlight.current = null;
  };

  const acceptSession = useCallback(
    (session: SessionDto) => {
      startGeneration();
      client.setCsrfToken(session.csrfToken);
      userCache.save(session.user);
      setState({ status: 'signedIn', user: session.user, confirmed: true });
    },
    [client],
  );

  const forget = useCallback(() => {
    startGeneration();
    client.setCsrfToken(null);
    userCache.save(null);
    setState({ status: 'signedOut' });
  }, [client]);

  const refresh = useCallback(() => {
    if (signingOut.current) return Promise.resolve();
    // Concurrent callers (mount, StrictMode's second mount, reconnects) share one request.
    if (inFlight.current) return inFlight.current;
    const startedIn = generation.current;
    const current: Promise<void> = api
      .me()
      .then(
        (session) => {
          if (generation.current !== startedIn) return;
          client.setCsrfToken(session.csrfToken);
          userCache.save(session.user);
          setState({ status: 'signedIn', user: session.user, confirmed: true });
        },
        (err: unknown) => {
          if (generation.current !== startedIn) return;
          if (err instanceof ApiRequestError && err.status === 401) {
            forget();
            return;
          }
          // No signal or the server is down: open with the last signed-in user if there is one.
          if (!(err instanceof NetworkError || err instanceof ApiRequestError)) console.error(err);
          const cached = userCache.load();
          setState(
            cached
              ? { status: 'signedIn', user: cached, confirmed: false }
              : { status: 'signedOut' },
          );
        },
      )
      .finally(() => {
        if (inFlight.current === current) inFlight.current = null;
      });
    inFlight.current = current;
    return current;
  }, [api, client, forget]);

  useEffect(() => {
    void refresh();
    // Another tab signed out: this tab's session is gone too, so check it (shows sign-in).
    const tabs =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(AUTH_CHANNEL) : null;
    if (tabs) tabs.onmessage = () => void refresh();
    channel.current = tabs;
    // The connection can come back without an 'online' event (the server was down, not the
    // network), so also re-check whenever the app comes back to the foreground.
    const onReturn = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('online', onReturn);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      tabs?.close();
      if (channel.current === tabs) channel.current = null;
      window.removeEventListener('online', onReturn);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [refresh]);

  const ensureConfirmed = useCallback(async () => {
    const current = stateRef.current;
    if (current.status === 'signedIn' && !current.confirmed) await refresh();
  }, [refresh]);

  const signOut = useCallback(
    async (cleanup?: () => Promise<void>) => {
      // Opened offline from the cache: get a CSRF token first, or the server will refuse the logout.
      await ensureConfirmed();
      // Anything already in flight belongs to the session being ended.
      startGeneration();
      const startedIn = generation.current;
      signingOut.current = true;
      try {
        await api.signOut();
      } catch (err) {
        // An expired session is already signed out; anything else is reported to the caller.
        if (!(err instanceof ApiRequestError && err.status === 401)) throw err;
      } finally {
        signingOut.current = false;
      }
      // A sign-in accepted while this was running is a newer session: leave it alone.
      if (generation.current !== startedIn) return;
      await cleanup?.();
      forget();
      channel.current?.postMessage('signedOut');
    },
    [api, ensureConfirmed, forget],
  );

  const completeOnboarding = useCallback(async () => {
    // A session check that started earlier would carry the not-yet-onboarded profile.
    startGeneration();
    const startedIn = generation.current;
    const user = await api.completeOnboarding();
    if (generation.current !== startedIn) return;
    // ...and so would one that started while this request was running.
    startGeneration();
    userCache.save(user);
    setState({ status: 'signedIn', user, confirmed: true });
  }, [api]);

  const value = useMemo(
    () => ({
      state,
      api,
      client,
      acceptSession,
      signOut,
      completeOnboarding,
      refresh,
      ensureConfirmed,
    }),
    [state, api, client, acceptSession, signOut, completeOnboarding, refresh, ensureConfirmed],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** The auth state and actions; throws if used outside <AuthProvider>. */
export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/** The signed-in user; only for components rendered inside the signed-in app. */
export function useUser(): UserDto {
  const { state } = useAuth();
  if (state.status !== 'signedIn') throw new Error('useUser needs a signed-in user');
  return state.user;
}
