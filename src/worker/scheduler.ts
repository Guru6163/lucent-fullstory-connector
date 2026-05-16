import cron from 'node-cron';
import type { SyncSchedulerTarget } from './connector.js';

const MS_PER_MINUTE = 60_000;

/**
 * Runs a sync at most once per `intervalMinutes` using a one-minute cron tick so any
 * interval (not only divisors of 60) is honored without invalid cron expressions.
 */
export function startSyncScheduler(intervalMinutes: number, target: SyncSchedulerTarget): () => void {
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
          await target.syncAllCustomers();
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
