import { config as loadEnv } from 'dotenv';

loadEnv();

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Application settings from environment only.
 * Per-customer secrets live in Supabase (`customers` table), never here.
 */
export const appConfig = {
  syncIntervalMinutes: readInt('SYNC_INTERVAL_MINUTES', 10),
  lookbackMinutes: readInt('LOOKBACK_MINUTES', 15),
} as const;
