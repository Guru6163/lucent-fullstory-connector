import axios from 'axios';
import type { LucentPayload } from '../types.js';

/**
 * Global Lucent API base URL (not a per-customer secret).
 * Override with `LUCENT_INGEST_URL` when targeting a non-default stack.
 */
const defaultBaseUrl = 'https://api.lucent.app/v1/ingest';

export class LucentIngestClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = process.env.LUCENT_INGEST_URL?.trim() || defaultBaseUrl) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  async pushReplay(lucentApiKey: string, body: LucentPayload): Promise<void> {
    const res = await axios.post(`${this.baseUrl}/replay`, body, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${lucentApiKey}`,
      },
      timeout: 120_000,
      validateStatus: () => true,
    });
    if (res.status >= 200 && res.status < 300) {
      return;
    }
    const detail = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    throw new Error(`Lucent ingest failed (${res.status}): ${detail}`);
  }
}
