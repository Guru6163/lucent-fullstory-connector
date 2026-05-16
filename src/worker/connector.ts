import { appConfig } from '../config.js';
import { customerStore } from '../db/customerStore.js';
import { fetchRecentSessions, fetchSessionEvents } from '../fullstory/client.js';
import { normalize, shouldSkipSession } from '../fullstory/normalizer.js';
import { pushSession } from '../lucent/client.js';
import type { CustomerConfig, SyncResult } from '../types.js';

/** In-memory dedup: orgId+sessionId seen within the last hour (production: DB or Redis). */
const recentSessionProcessedAt = new Map<string, number>();
const DEDUP_TTL_MS = 60 * 60 * 1000;

function sessionDedupKey(orgId: string, sessionId: string): string {
  return `${orgId}:${sessionId}`;
}

function pruneRecentSessions(now: number): void {
  for (const [key, ts] of recentSessionProcessedAt) {
    if (now - ts > DEDUP_TTL_MS) {
      recentSessionProcessedAt.delete(key);
    }
  }
}

function wasRecentlyProcessed(orgId: string, sessionId: string, now: number): boolean {
  pruneRecentSessions(now);
  const ts = recentSessionProcessedAt.get(sessionDedupKey(orgId, sessionId));
  return ts !== undefined && now - ts < DEDUP_TTL_MS;
}

function markSessionProcessed(orgId: string, sessionId: string, now: number): void {
  recentSessionProcessedAt.set(sessionDedupKey(orgId, sessionId), now);
}

async function syncOneCustomer(customer: CustomerConfig): Promise<SyncResult> {
  const started = Date.now();
  console.log(`Syncing org: ${customer.orgId}`);

  const errors: string[] = [];
  let sessionsFound = 0;
  let sessionsPushed = 0;
  let sessionsSkipped = 0;

  try {
    const sessions = await fetchRecentSessions(
      customer.fullstoryApiKey,
      customer.fullstoryRegion,
      appConfig.lookbackMinutes,
      customer.fullstoryOrgId,
    );
    sessionsFound = sessions.length;

    for (const session of sessions) {
      const now = Date.now();

      if (wasRecentlyProcessed(customer.orgId, session.id, now)) {
        sessionsSkipped += 1;
        continue;
      }

      if (shouldSkipSession(session)) {
        sessionsSkipped += 1;
        markSessionProcessed(customer.orgId, session.id, Date.now());
        continue;
      }

      try {
        const events = await fetchSessionEvents(
          customer.fullstoryApiKey,
          customer.fullstoryRegion,
          session.id,
        );

        if (events.length === 0) {
          sessionsSkipped += 1;
          console.warn(`[connector] session ${session.id}: no events — skip`);
          markSessionProcessed(customer.orgId, session.id, Date.now());
          continue;
        }

        const payload = normalize(session, events, customer.orgId);
        const ok = await pushSession(customer.lucentApiKey, payload);
        if (!ok) {
          sessionsSkipped += 1;
          errors.push(`session ${session.id}: Lucent ingest failed`);
          continue;
        }

        sessionsPushed += 1;
        markSessionProcessed(customer.orgId, session.id, Date.now());
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`session ${session.id}: ${msg}`);
        sessionsSkipped += 1;
      }
    }

    await customerStore.updateLastSync(customer.orgId, Date.now(), sessionsPushed);
    if (errors.length > 0) {
      await customerStore.recordError(customer.orgId, errors.join('; '));
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    errors.push(`fetch sessions: ${msg}`);
    await customerStore.recordError(customer.orgId, msg);
  }

  const durationS = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `${customer.orgId}: ${sessionsFound} sessions found, ${sessionsPushed} pushed, ${sessionsSkipped} skipped (${durationS}s)`,
  );

  return finalize(customer.orgId, started, { sessionsFound, sessionsPushed, sessionsSkipped, errors });
}

/**
 * Sync all active customers from Supabase, sequentially, with in-memory session deduping.
 */
export async function syncAllCustomers(): Promise<SyncResult[]> {
  const customers = await customerStore.getAllActive();
  console.log(`Starting sync for ${customers.length} active customers`);

  const results: SyncResult[] = [];
  for (const customer of customers) {
    results.push(await syncOneCustomer(customer));
  }

  const totalPushed = results.reduce((acc, r) => acc + r.sessionsPushed, 0);
  const totalErrors = results.reduce((acc, r) => acc + r.errors.length, 0);
  console.log(`Sync complete — ${results.length} orgs, ${totalPushed} sessions pushed, ${totalErrors} errors`);

  return results;
}

/**
 * Sync a single customer by Lucent `org_id` (for testing without running all orgs).
 */
export async function syncSingleCustomer(orgId: string): Promise<SyncResult> {
  const customer = await customerStore.getByOrgId(orgId);
  const started = Date.now();

  if (!customer) {
    return finalize(orgId, started, {
      sessionsFound: 0,
      sessionsPushed: 0,
      sessionsSkipped: 0,
      errors: ['Customer not found'],
    });
  }

  if (!customer.isActive) {
    return finalize(orgId, started, {
      sessionsFound: 0,
      sessionsPushed: 0,
      sessionsSkipped: 0,
      errors: ['Customer is not active'],
    });
  }

  return syncOneCustomer(customer);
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

/** @deprecated Use `syncAllCustomers` directly. */
export async function syncAllActive(): Promise<SyncResult[]> {
  return syncAllCustomers();
}

/** What the cron scheduler invokes. */
export type SyncSchedulerTarget = {
  syncAllCustomers(): Promise<SyncResult[]>;
};
