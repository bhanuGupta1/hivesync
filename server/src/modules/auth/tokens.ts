import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import type { Clock } from '../../lib/clock.js';

export const SESSION_TTL_SECONDS = 8 * 60 * 60;
export const LOGIN_NONCE_TTL_SECONDS = 5 * 60;
const ISSUER = 'hivesync-api';
const AUDIENCE = 'hivesync-web';

function hmac(secret: string, value: string) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createTokenService(
  secrets: { sessionSecret: string; csrfSecret: string },
  clock: Clock,
) {
  const sessionKey = new TextEncoder().encode(secrets.sessionSecret);

  return {
    async issueSessionToken(sessionId: string, userId: string) {
      const issuedAt = Math.floor(clock.now().getTime() / 1000);
      return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(userId)
        .setJti(sessionId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + SESSION_TTL_SECONDS)
        .sign(sessionKey);
    },

    /** Returns the session id and user id, or null for any invalid, expired or tampered token. */
    async verifySessionToken(token: string) {
      try {
        const { payload } = await jwtVerify(token, sessionKey, {
          algorithms: ['HS256'],
          issuer: ISSUER,
          audience: AUDIENCE,
          currentDate: clock.now(),
        });
        if (!payload.jti || !payload.sub) return null;
        return { sessionId: payload.jti, userId: payload.sub };
      } catch {
        return null;
      }
    },

    csrfTokenFor(sessionId: string) {
      return hmac(secrets.csrfSecret, `csrf:${sessionId}`);
    },

    csrfTokenMatches(sessionId: string, provided: string | undefined) {
      return (
        typeof provided === 'string' &&
        safeEqual(provided, hmac(secrets.csrfSecret, `csrf:${sessionId}`))
      );
    },

    /** A random nonce plus the signed cookie value that carries it to the Google sign-in request. */
    createLoginNonce() {
      const nonce = randomBytes(18).toString('base64url');
      const expires = Math.floor(clock.now().getTime() / 1000) + LOGIN_NONCE_TTL_SECONDS;
      const body = `${nonce}.${expires}`;
      return { nonce, cookie: `${body}.${hmac(secrets.sessionSecret, `login:${body}`)}` };
    },

    readLoginNonce(cookie: string | undefined) {
      if (!cookie) return null;
      const [nonce, expires, signature] = cookie.split('.');
      if (!nonce || !expires || !signature) return null;
      if (!safeEqual(signature, hmac(secrets.sessionSecret, `login:${nonce}.${expires}`)))
        return null;
      if (Number(expires) * 1000 < clock.now().getTime()) return null;
      return nonce;
    },
  };
}

export type TokenService = ReturnType<typeof createTokenService>;
