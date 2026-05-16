import axios from 'axios';
import type { LucentPayload } from '../types.js';

const INGEST_URL = 'https://batch-jobs-lucent.onrender.com/api/sdk/replay';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOkResponse(status: number, data: unknown): boolean {
  if (status < 200 || status >= 300) {
    return false;
  }
  return typeof data === 'object' && data !== null && (data as { ok?: unknown }).ok === true;
}

async function postReplayOnce(
  lucentApiKey: string,
  payload: LucentPayload,
): Promise<{ status: number; data: unknown }> {
  try {
    const res = await axios.post(INGEST_URL, payload, {
      headers: {
        'X-Lucent-Api-Key': lucentApiKey,
        'Content-Type': 'application/json',
      },
      timeout: 120_000,
      validateStatus: () => true,
    });
    return { status: res.status, data: res.data };
  } catch (e) {
    console.error('[lucent] pushSession request error:', e);
    return { status: 0, data: null };
  }
}

async function doPushSession(lucentApiKey: string, payload: LucentPayload): Promise<boolean> {
  let { status, data } = await postReplayOnce(lucentApiKey, payload);

  if (status === 429) {
    await sleep(5000);
    const retry = await postReplayOnce(lucentApiKey, payload);
    status = retry.status;
    data = retry.data;
  }

  if (status === 401) {
    console.warn('[lucent] Invalid Lucent API key for this org');
    return false;
  }

  if (status >= 500 && status < 600) {
    console.warn('[lucent] pushSession server error:', status, data);
    return false;
  }

  return isOkResponse(status, data);
}

/**
 * POST a single replay payload. Uses `lucentApiKey` from the caller (never from env).
 * Never throws; returns whether the server responded with `{ ok: true }`.
 */
export async function pushSession(lucentApiKey: string, payload: LucentPayload): Promise<boolean> {
  return doPushSession(lucentApiKey, payload);
}

async function runPushSessionBatch(
  lucentApiKey: string,
  payloads: LucentPayload[],
): Promise<{ succeeded: number; failed: number }> {
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < payloads.length; i += 1) {
    const payload = payloads[i];
    if (!payload) {
      failed += 1;
      continue;
    }
    const ok = await doPushSession(lucentApiKey, payload);
    if (ok) {
      succeeded += 1;
    } else {
      failed += 1;
    }
    if (i < payloads.length - 1) {
      await sleep(500);
    }
  }

  return { succeeded, failed };
}

/**
 * Push payloads one at a time with 500ms spacing (rate-limit friendly).
 */
export async function pushSessionBatch(
  lucentApiKey: string,
  payloads: LucentPayload[],
): Promise<{ succeeded: number; failed: number }> {
  return runPushSessionBatch(lucentApiKey, payloads);
}

/** Thin facade for dependency injection (same API as standalone functions). */
export class LucentIngestClient {
  pushSession(lucentApiKey: string, payload: LucentPayload): Promise<boolean> {
    return doPushSession(lucentApiKey, payload);
  }

  pushSessionBatch(lucentApiKey: string, payloads: LucentPayload[]): Promise<{ succeeded: number; failed: number }> {
    return runPushSessionBatch(lucentApiKey, payloads);
  }
}
