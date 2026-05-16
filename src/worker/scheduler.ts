import cron from 'node-cron';
import { syncAllCustomers } from './connector.js';

const log = {
  info: (...args: unknown[]) => console.log('[scheduler]', ...args),
  warn: (...args: unknown[]) => console.warn('[scheduler]', ...args),
};

let isRunning = false;

/**
 * Cron: every N minutes in the minute field (see `cronExpression` below). Returns `stop` to cancel the job.
 */
export function startScheduler(intervalMinutes: number): () => void {
  const n = Math.max(1, Math.min(59, Math.floor(intervalMinutes)));
  if (n !== intervalMinutes) {
    log.warn(`intervalMinutes ${intervalMinutes} clamped to ${n} for cron minute field (1–59)`);
  }

  const cronExpression = `*/${n} * * * *`;

  const task = cron.schedule(
    cronExpression,
    () => {
      void (async () => {
        if (isRunning) {
          log.warn('Previous sync still running — skipping this tick');
          return;
        }
        isRunning = true;
        try {
          await syncAllCustomers();
        } catch (e) {
          console.error('[scheduler] sync failed', e);
        } finally {
          isRunning = false;
        }
      })();
    },
    { timezone: process.env.TZ || 'UTC' },
  );

  log.info(`Scheduler started — every ${intervalMinutes} minutes`);

  return () => {
    task.stop();
  };
}
