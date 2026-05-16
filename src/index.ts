import { appConfig } from './config.js';
import { testConnection } from './db/schema.js';
import { syncAllCustomers } from './worker/connector.js';
import { startSyncScheduler } from './worker/scheduler.js';

const runOnce = process.argv.includes('--once');

async function main(): Promise<void> {
  const ok = await testConnection();
  if (!ok) {
    process.exit(1);
  }

  if (runOnce) {
    const results = await syncAllCustomers();
    for (const r of results) {
      if (r.errors.length > 0) {
        console.error(`[sync] org=${r.orgId} errors:\n${r.errors.join('\n')}`);
      }
    }
    if (results.length === 0) {
      console.log('[sync] no active customers in database');
    }
    return;
  }

  let stopScheduler: (() => void) | undefined;

  const shutdown = (): void => {
    stopScheduler?.();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  console.log(
    `[boot] interval=${appConfig.syncIntervalMinutes}m lookback=${appConfig.lookbackMinutes}m`,
  );

  await syncAllCustomers();

  stopScheduler = startSyncScheduler(appConfig.syncIntervalMinutes, { syncAllCustomers });

  await new Promise<void>(() => {
    /* keep process alive until signal */
  });
}

void main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
