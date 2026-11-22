import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import type { AppContext } from './context.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { systemClock } from './lib/clock.js';
import { createLogger } from './lib/logger.js';
import { createGoogleVerifier } from './modules/auth/google.js';
import { createTokenService } from './modules/auth/tokens.js';
import { startNotificationWorker } from './modules/notifications/worker.js';
import { WebPushSender } from './modules/push/sender.js';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');

const ctx: AppContext = {
  config,
  logger,
  clock: systemClock,
  tokens: createTokenService(
    { sessionSecret: config.SESSION_SECRET, csrfSecret: config.CSRF_SECRET },
    systemClock,
  ),
  google: createGoogleVerifier(config.GOOGLE_CLIENT_ID),
  push: new WebPushSender({
    publicKey: config.VAPID_PUBLIC_KEY,
    privateKey: config.VAPID_PRIVATE_KEY,
    subject: config.VAPID_SUBJECT,
  }),
};

await connectDatabase(config.MONGODB_URI);
logger.info('connected to mongodb');
if (!ctx.push.enabled) logger.warn('VAPID keys are not set; push notifications are disabled');

const stopWorker = startNotificationWorker({ sender: ctx.push, clock: ctx.clock, logger });
const server = createApp(ctx).listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'api listening');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down');
  stopWorker();
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
