import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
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
