import { randomUUID } from 'node:crypto';
import { Router, type CookieOptions, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { devLoginSchema, googleLoginSchema, type SessionDto } from '@hivesync/shared';
import type { AppContext } from '../../context.js';
import { forbidden, HttpError } from '../../lib/errors.js';
import { authenticate, requireCsrf, SESSION_COOKIE } from '../../middleware/security.js';
import { parse } from '../../middleware/validate.js';
import { toUserDto } from '../users/dto.js';
import { UserModel, type UserDoc } from '../users/model.js';
import { GoogleTokenError } from './google.js';
import { SessionModel } from './sessionModel.js';
import { LOGIN_NONCE_TTL_SECONDS, SESSION_TTL_SECONDS } from './tokens.js';

const LOGIN_COOKIE = 'hs_login';

export function authRoutes(ctx: AppContext) {
  const router = Router();
  const secure = ctx.config.NODE_ENV === 'production';
  const sessionCookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/api' };
  const loginCookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/api/auth' };

  const signInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => ctx.config.NODE_ENV === 'test',
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Too many sign-in attempts. Try again in a few minutes.')),
  });

  async function startSession(user: UserDoc, req: Request, res: Response): Promise<SessionDto> {
    const sessionId = randomUUID();
    const now = ctx.clock.now();
    await SessionModel.create({
      _id: sessionId,
      userId: user._id,
      expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
      userAgent: (req.get('user-agent') ?? '').slice(0, 200),
    });
    const token = await ctx.tokens.issueSessionToken(sessionId, user.id);
    res.cookie(SESSION_COOKIE, token, { ...sessionCookie, maxAge: SESSION_TTL_SECONDS * 1000 });
    req.log?.info({ userId: user.id }, 'signed in');
    return { user: await toUserDto(user), csrfToken: ctx.tokens.csrfTokenFor(sessionId) };
  }

  router.get('/nonce', (_req, res) => {
    const { nonce, cookie } = ctx.tokens.createLoginNonce();
    res.cookie(LOGIN_COOKIE, cookie, { ...loginCookie, maxAge: LOGIN_NONCE_TTL_SECONDS * 1000 });
    res.json({ nonce, googleClientId: ctx.config.GOOGLE_CLIENT_ID || null, devLogin: devLoginEnabled(ctx) });
  });

  router.post('/google', signInLimiter, async (req, res) => {
    const { credential } = parse(googleLoginSchema, req.body);
    const expectedNonce = ctx.tokens.readLoginNonce(req.cookies?.[LOGIN_COOKIE]);
    res.clearCookie(LOGIN_COOKIE, loginCookie);
