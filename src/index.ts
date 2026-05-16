import { appConfig, validateEnv } from './config.js';
import { initDb } from './db/initDb.js';
import { syncAllCustomers } from './worker/connector.js';
import { startScheduler } from './worker/scheduler.js';

async function main(): Promise<void> {
  validateEnv();

  const { activeCustomerCount } = await initDb();
  console.log(`[boot] Active customers in database: ${activeCustomerCount}`);

  await syncAllCustomers();

  const stopScheduler = startScheduler(appConfig.syncIntervalMinutes);

  const shutdown = (): void => {
    console.log('Shutting down...');
    stopScheduler();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await new Promise<void>(() => {
    /* keep process alive until signal */
  });
}

void main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
