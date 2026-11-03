import { ROLES, type UserDto } from '@hivesync/shared';

const KEY = 'hivesync.lastUser';
const VERSION = 1;

/**
 * The last signed-in user's profile, so the app can open offline after a first sign-in. It holds no
 * session token or CSRF token, and is only trusted for display until the server confirms the session.
 */
export const userCache = {
  load(): UserDto | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const stored: unknown = JSON.parse(raw);
      if (isStored(stored)) return stored.user;
      localStorage.removeItem(KEY);
    } catch {
      // Unreadable or unavailable storage is treated as "nothing cached".
    }
    return null;
  },

  save(user: UserDto | null) {
    try {
      if (user) localStorage.setItem(KEY, JSON.stringify({ v: VERSION, user }));
      else localStorage.removeItem(KEY);
    } catch {
      // Storage can be unavailable (private mode); the app still works online without the copy.
    }
  },
};

function isStored(value: unknown): value is { v: number; user: UserDto } {
  if (!isRecord(value) || value.v !== VERSION || !isRecord(value.user)) return false;
  const u = value.user;
  return (
    typeof u.id === 'string' &&
    typeof u.email === 'string' &&
    typeof u.name === 'string' &&
    u.name.length > 0 &&
    (ROLES as readonly unknown[]).includes(u.role) &&
    typeof u.businessId === 'string' &&
    typeof u.businessName === 'string' &&
    (u.onboardedAt === null || typeof u.onboardedAt === 'string')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
