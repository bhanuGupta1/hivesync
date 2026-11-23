import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { createServices } from './container.js';
import type { AppContext } from './context.js';
import { databaseReady } from './db/connection.js';
import { HttpError } from './lib/errors.js';
import { errorHandler, notFoundRoute } from './middleware/errorHandler.js';
import { authenticate, checkOrigin, noStore, requireCsrf } from './middleware/security.js';
import { authRoutes } from './modules/auth/routes.js';
import { noticeRoutes } from './modules/notices/routes.js';
import { orchardRoutes } from './modules/orchards/routes.js';
import { placementRoutes } from './modules/placements/routes.js';
import { pushRoutes } from './modules/push/routes.js';
import { meRoutes } from './modules/users/routes.js';

const GOOGLE = 'https://accounts.google.com';

export function createApp(ctx: AppContext) {
  const services = createServices();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', ctx.config.TRUST_PROXY);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", `${GOOGLE}/gsi/client`],
          frameSrc: [`${GOOGLE}/gsi/`],
          connectSrc: ["'self'", `${GOOGLE}/gsi/`],
          styleSrc: ["'self'", "'unsafe-inline'", `${GOOGLE}/gsi/style`],
          imgSrc: ["'self'", 'data:', 'https://*.googleusercontent.com'],
          fontSrc: ["'self'"],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      // Google Sign-In opens a popup that must be able to message this window.
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );
  app.use(
    pinoHttp({
      logger: ctx.logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    }),
  );
  app.use(
    cors({
      origin: ctx.config.CLIENT_ORIGINS,
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'],
      exposedHeaders: ['Idempotent-Replayed', 'X-Request-Id'],
    }),
  );
  // Before body parsing, so a rejected body (400, 413) is not cacheable either.
  app.use('/api', noStore);
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());

  const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) =>
      ctx.config.NODE_ENV === 'test' || ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    // Signed-in writes are limited per user; ipKeyGenerator groups IPv6 by subnet so rotating addresses can't dodge it.
    keyGenerator: (req) => req.auth?.user.id ?? ipKeyGenerator(req.ip ?? ''),
    handler: (_req, _res, next) =>
      next(
        new HttpError(
          429,
          'rate_limited',
          'Too many changes in a short time. Please wait a moment.',
        ),
      ),
  });

  const api = Router();
  api.use(checkOrigin(ctx.config.CLIENT_ORIGINS));
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok', database: databaseReady() ? 'up' : 'down' });
  });
  api.use('/auth', authRoutes(ctx));

  // Chain of responsibility for everything below: session, CSRF, rate limit, then the route's own
  // role check and validation.
  const signedIn = [authenticate(ctx.tokens, ctx.clock), requireCsrf(ctx.tokens), writeLimiter];
  api.use('/me', ...signedIn, meRoutes(ctx));
  api.use('/orchards', ...signedIn, orchardRoutes(services.orchards));
  api.use('/placements', ...signedIn, placementRoutes(services.placements, ctx.clock));
  api.use('/notices', ...signedIn, noticeRoutes(services.notices, ctx.clock));
  api.use('/push', ...signedIn, pushRoutes(ctx));
  api.use(notFoundRoute);
  app.use('/api', api);

  const dist = ctx.config.CLIENT_DIST ? resolve(ctx.config.CLIENT_DIST) : '';
  if (dist && existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(resolve(dist, 'index.html'));
    });
  }

  app.use(errorHandler(ctx.logger));
  return app;
}
