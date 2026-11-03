import type { SessionDto, UserDto } from '@hivesync/shared';
import { http, type HttpClient } from './http';

export interface LoginOptions {
  nonce: string;
  googleClientId: string | null;
  devLogin: boolean;
}

/** Calls to /api/auth and /api/me. The session itself lives in an HttpOnly cookie. */
export class AuthApi {
  constructor(private readonly client: HttpClient = http) {}

  /** Also sets the short-lived login cookie that the Google sign-in is checked against. */
  loginOptions() {
    return this.client.get<LoginOptions>('/auth/nonce');
  }

  /** Exchanges a Google ID token (bound to the login nonce) for a session. */
  signInWithGoogle(credential: string) {
    return this.client.post<SessionDto>('/auth/google', { body: { credential } });
  }

  /** Development and test only: signs in as a seeded user by email. */
  devSignIn(email: string) {
    return this.client.post<SessionDto>('/auth/dev-login', { body: { email } });
  }

  /** The current session's user and a CSRF token; 401 when signed out. */
  me() {
    return this.client.get<SessionDto>('/auth/me');
  }

  /** Revokes the session on the server and clears its cookie. */
  signOut() {
    return this.client.post<void>('/auth/logout');
  }

  /** Marks first-run onboarding as done. */
  completeOnboarding() {
    return this.client.patch<UserDto>('/me', { body: { onboarded: true } });
  }
}
