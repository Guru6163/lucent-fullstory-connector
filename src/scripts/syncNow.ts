import 'dotenv/config';

import { validateEnv } from '../config.js';
import { testConnection } from '../db/schema.js';
import { syncAllCustomers } from '../worker/connector.js';

async function run(): Promise<void> {
  validateEnv();
  const ok = await testConnection();
  if (!ok) {
    process.exit(1);
  }
  await syncAllCustomers();
}

void run().catch((err) => {
  console.error('[sync:now]', err);
  process.exit(1);
});
