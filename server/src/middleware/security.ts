import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Role } from '@hivesync/shared';
import { forbidden, HttpError, unauthenticated } from '../lib/errors.js';
import type { Clock } from '../lib/clock.js';
import type { TokenService } from '../modules/auth/tokens.js';
import { SessionModel } from '../modules/auth/sessionModel.js';
import { UserModel } from '../modules/users/model.js';

export const SESSION_COOKIE = 'hs_session';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Browsers always send Origin on cross-site writes, so a write from a page that isn't ours is
 * refused here. Requests without an Origin (Postman, curl) still need a valid CSRF token.
 */
export function checkOrigin(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin !== undefined && !allowed.has(origin)) {
      return next(new HttpError(403, 'csrf_failed', 'Request origin is not allowed'));
    }
    next();
  };
}

export function authenticate(tokens: TokenService, clock: Clock): RequestHandler {
  return async (req, _res, next) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!token) return next(unauthenticated());
    const claims = await tokens.verifySessionToken(token);
    if (!claims) return next(unauthenticated('Your session has ended. Please sign in again.'));

    const session = await SessionModel.findOne({
      _id: claims.sessionId,
      revokedAt: null,
      expiresAt: { $gt: clock.now() },
    }).lean();
    if (!session || session.userId.toString() !== claims.userId) {
      return next(unauthenticated('Your session has ended. Please sign in again.'));
    }

    // Reloaded on every request, so disabling an account or changing a role applies immediately.
    const user = await UserModel.findById(session.userId);
    if (!user || !user.active) return next(unauthenticated('This account is no longer active'));

    req.auth = { user, sessionId: session._id };
    next();
  };
}

export function requireCsrf(tokens: TokenService): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!req.auth || !tokens.csrfTokenMatches(req.auth.sessionId, req.get('x-csrf-token'))) {
      return next(
        new HttpError(403, 'csrf_failed', 'Security check failed. Refresh the page and try again.'),
      );
    }
    next();
  };
}

export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (req.auth?.user.role !== role) return next(forbidden());
    next();
  };
}

export function noStore(_req: Request, res: Response, next: NextFunction) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function currentUser(req: Request) {
  if (!req.auth) throw unauthenticated();
  return req.auth.user;
}
