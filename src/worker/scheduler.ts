import cron from 'node-cron';
import type { SyncConnector } from './connector.js';

const MS_PER_MINUTE = 60_000;

/**
 * Runs a sync at most once per `intervalMinutes` using a one-minute cron tick so any
 * interval (not only divisors of 60) is honored without invalid cron expressions.
 */
export function startSyncScheduler(intervalMinutes: number, connector: SyncConnector): () => void {
  const periodMs = Math.max(1, intervalMinutes) * MS_PER_MINUTE;
  let lastRunAt = 0;
  let running = false;

  const task = cron.schedule(
    '* * * * *',
    () => {
      void (async () => {
        const now = Date.now();
        if (now - lastRunAt < periodMs || running) {
          return;
        }
        running = true;
        lastRunAt = now;
        try {
          await connector.syncAllActive();
        } catch (e) {
          console.error('[scheduler] sync failed', e);
        } finally {
          running = false;
        }
      })();
    },
    { timezone: process.env.TZ || 'UTC' },
  );

  return () => {
    task.stop();
  };
}
