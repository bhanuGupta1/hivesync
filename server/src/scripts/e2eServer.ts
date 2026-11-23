import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import webpush from 'web-push';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { seedDatabase } from '../seed/seed.js';

// A throwaway API for the browser tests: an in-memory replica set (transactions need one), fresh
// seed data and dev sign-in (NODE_ENV=development turns the write rate limiter on). It refuses
// to run anywhere near production settings.
if (process.env.NODE_ENV === 'production') {
  console.error('refusing to start the end-to-end server in production');
  process.exit(1);
}

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const secret = () => randomBytes(48).toString('base64url');
// A fresh VAPID key pair per run, so push subscription works without any setup.
const vapid = webpush.generateVAPIDKeys();
Object.assign(process.env, {
  NODE_ENV: process.env.NODE_ENV ?? 'test',
  MONGODB_URI: replSet.getUri('hivesync-e2e'),
  PORT: process.env.PORT ?? '4100',
  CLIENT_ORIGINS: process.env.CLIENT_ORIGINS ?? 'http://localhost:5174',
  ENABLE_DEV_LOGIN: 'true',
  SESSION_SECRET: secret(),
  CSRF_SECRET: secret(),
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY ?? vapid.publicKey,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY ?? vapid.privateKey,
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
});

await connectDatabase(process.env.MONGODB_URI!);
await seedDatabase({
  now: new Date(),
  // Lets a real Google account sign in as a demo user (matched by verified email).
  beekeeperEmail: process.env.SEED_BEEKEEPER_EMAIL,
  managerEmail: process.env.SEED_MANAGER_EMAIL,
});
await disconnectDatabase();

const stop = () => void replSet.stop().finally(() => process.exit(0));
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

await import('../server.js');
