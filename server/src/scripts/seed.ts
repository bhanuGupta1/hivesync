import { loadConfig } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { seedDatabase } from '../seed/seed.js';

const config = loadConfig();
if (config.NODE_ENV === 'production') {
  console.error('refusing to seed a production database');
  process.exit(1);
}

await connectDatabase(config.MONGODB_URI);
await seedDatabase({
  now: new Date(),
  beekeeperEmail: process.env.SEED_BEEKEEPER_EMAIL,
  managerEmail: process.env.SEED_MANAGER_EMAIL,
});
await disconnectDatabase();
console.log('seeded demo data');
