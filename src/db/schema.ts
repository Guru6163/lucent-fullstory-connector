import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!);

export async function testConnection(): Promise<boolean> {
  try {
    const { count, error } = await supabase.from('customers').select('*', { count: 'exact', head: true });
    if (error) {
      console.error('[supabase] testConnection failed:', error.message);
      return false;
    }
    console.log(`[supabase] customers count: ${count ?? 0}`);
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[supabase] testConnection exception:', msg);
    return false;
  }
}
