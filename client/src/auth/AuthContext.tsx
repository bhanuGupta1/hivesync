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
  /** Called by the sign-in page once the server has created a session. */
  acceptSession(session: SessionDto): void;
  /** Ends the session on the server and forgets this user on this device. */
  signOut(): Promise<void>;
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
