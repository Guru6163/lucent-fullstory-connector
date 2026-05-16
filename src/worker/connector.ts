import type { CustomerConfig, SyncResult } from '../types.js';
import type { CustomerStore } from '../db/customerStore.js';
import { fetchRecentSessions, fetchSessionEvents } from '../fullstory/client.js';
import { normalize, shouldSkipSession } from '../fullstory/normalizer.js';
import { LucentIngestClient } from '../lucent/client.js';

export interface SyncConnectorDeps {
  customers: CustomerStore;
  lucent: LucentIngestClient;
  lookbackMinutes: number;
}

export class SyncConnector {
  constructor(private readonly deps: SyncConnectorDeps) {}

  async syncCustomer(customer: CustomerConfig): Promise<SyncResult> {
    const started = Date.now();
    const errors: string[] = [];
    let sessionsFound = 0;
    let sessionsPushed = 0;
    let sessionsSkipped = 0;

    const lookbackMs = this.deps.lookbackMinutes * 60_000;
    const since = customer.lastSyncAt ?? Date.now() - lookbackMs;

    try {
      const sessions = await fetchRecentSessions(
        customer.fullstoryApiKey,
        customer.fullstoryRegion,
        this.deps.lookbackMinutes,
        customer.fullstoryOrgId,
      );
      const inWindow = sessions.filter((s) => s.startTime >= since);
      sessionsFound = inWindow.length;

      for (const session of inWindow) {
        if (shouldSkipSession(session)) {
          sessionsSkipped += 1;
          continue;
        }
        try {
          const events = await fetchSessionEvents(
            customer.fullstoryApiKey,
            customer.fullstoryRegion,
            session.id,
          );
          const payload = normalize(session, events, customer.orgId);
          const ok = await this.deps.lucent.pushSession(customer.lucentApiKey, payload);
          if (!ok) {
            errors.push(`session ${session.id}: Lucent ingest failed`);
            sessionsSkipped += 1;
          } else {
            sessionsPushed += 1;
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`session ${session.id}: ${msg}`);
          sessionsSkipped += 1;
        }
      }

      await this.deps.customers.updateLastSync(customer.orgId, Date.now(), sessionsPushed);
      if (errors.length > 0) {
        await this.deps.customers.recordError(customer.orgId, errors.join('; '));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`fetch sessions: ${msg}`);
      await this.deps.customers.recordError(customer.orgId, msg);
    }

    return finalize(customer.orgId, started, { sessionsFound, sessionsPushed, sessionsSkipped, errors });
  }

  async syncAllActive(): Promise<SyncResult[]> {
    const customers = await this.deps.customers.getAllActive();
    const results: SyncResult[] = [];
    for (const c of customers) {
      results.push(await this.syncCustomer(c));
    }
    return results;
  }
}

function finalize(
  orgId: string,
  started: number,
  partial: Omit<SyncResult, 'orgId' | 'durationMs'>,
): SyncResult {
  return {
    orgId,
    ...partial,
    durationMs: Date.now() - started,
  };
}
