import type { CustomerConfig } from '../types.js';
import { supabase } from './schema.js';

function mapRow(row: Record<string, unknown>): CustomerConfig {
  return {
    id: Number(row.id),
    orgId: String(row.org_id),
    lucentApiKey: String(row.lucent_api_key),
    fullstoryApiKey: String(row.fullstory_api_key),
    fullstoryOrgId: String(row.fullstory_org_id),
    fullstoryRegion: row.fullstory_region === 'eu1' ? 'eu1' : 'na1',
    connectedAt: Number(row.connected_at),
    lastSyncAt: row.last_sync_at === null || row.last_sync_at === undefined ? null : Number(row.last_sync_at),
    isActive: Boolean(row.is_active),
    sessionsSyncedTotal: Number(row.sessions_synced_total ?? 0),
    lastError: row.last_error === null || row.last_error === undefined ? null : String(row.last_error),
  };
}

export async function getAllActive(): Promise<CustomerConfig[]> {
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('is_active', true)
    .order('org_id', { ascending: true });

  if (error) {
    console.error('[customerStore] getAllActive:', error.message);
    return [];
  }
  if (!data?.length) {
    return [];
  }
  return data.map((row) => mapRow(row as Record<string, unknown>));
}

export async function getByOrgId(orgId: string): Promise<CustomerConfig | null> {
  const { data, error } = await supabase.from('customers').select('*').eq('org_id', orgId).single();

  if (error || !data) {
    return null;
  }
  return mapRow(data as Record<string, unknown>);
}

export async function upsert(config: {
  orgId: string;
  lucentApiKey: string;
  fullstoryApiKey: string;
  fullstoryOrgId: string;
  fullstoryRegion: 'na1' | 'eu1';
}): Promise<boolean> {
  const { error } = await supabase.from('customers').upsert(
    {
      org_id: config.orgId,
      lucent_api_key: config.lucentApiKey,
      fullstory_api_key: config.fullstoryApiKey,
      fullstory_org_id: config.fullstoryOrgId,
      fullstory_region: config.fullstoryRegion,
    },
    { onConflict: 'org_id' },
  );

  if (error) {
    console.error('[customerStore] upsert:', error.message);
    return false;
  }
  return true;
}

export async function updateLastSync(orgId: string, timestamp: number, sessionsSynced: number): Promise<void> {
  const existing = await getByOrgId(orgId);
  const currentTotal = existing?.sessionsSyncedTotal ?? 0;
  const nextTotal = currentTotal + sessionsSynced;

  const { error } = await supabase
    .from('customers')
    .update({
      last_sync_at: timestamp,
      sessions_synced_total: nextTotal,
      last_error: null,
    })
    .eq('org_id', orgId);

  if (error) {
    console.error('[customerStore] updateLastSync:', error.message);
  }
}

export async function recordError(orgId: string, errorMessage: string): Promise<void> {
  const { error } = await supabase.from('customers').update({ last_error: errorMessage }).eq('org_id', orgId);

  if (error) {
    console.error('[customerStore] recordError:', error.message);
  }
}

export async function deactivate(orgId: string): Promise<void> {
  const { error } = await supabase.from('customers').update({ is_active: false }).eq('org_id', orgId);

  if (error) {
    console.error('[customerStore] deactivate:', error.message);
  }
}

/** Shape used by workers/tests that inject a customer store (Supabase-backed). */
export type CustomerStore = {
  getAllActive: typeof getAllActive;
  getByOrgId: typeof getByOrgId;
  upsert: typeof upsert;
  updateLastSync: typeof updateLastSync;
  recordError: typeof recordError;
  deactivate: typeof deactivate;
};

export const customerStore: CustomerStore = {
  getAllActive,
  getByOrgId,
  upsert,
  updateLastSync,
  recordError,
  deactivate,
};
