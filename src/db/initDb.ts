import { getAllActive } from './customerStore.js';
import { testConnection } from './schema.js';

/**
 * Validates Supabase connectivity. Tables are managed in the Supabase dashboard;
 * there is no DDL from this app. If there are zero active customers, logs onboarding hint.
 */
export async function initDb(): Promise<{ activeCustomerCount: number }> {
  const ok = await testConnection();
  if (!ok) {
    throw new Error('Database init failed: could not reach Supabase or `customers` table');
  }

  const customers = await getAllActive();
  const activeCustomerCount = customers.length;

  if (activeCustomerCount === 0) {
    console.warn('[init] No active customers — onboard with: npm run add:customer -- <orgId> <fullstoryApiKey> <lucentApiKey> <region>');
  }

  return { activeCustomerCount };
}
