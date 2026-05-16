import 'dotenv/config';

import { validateEnv } from '../config.js';
import { upsert } from '../db/customerStore.js';
import { testConnection as testFullStoryConnection } from '../fullstory/client.js';

function usage(): void {
  console.error(
    'Usage: npm run add:customer -- <orgId> <fullstoryApiKey> <lucentApiKey> <region>\n' +
      '  region: na1 | eu1\n' +
      'Example: npm run add:customer -- acme na1.abc123 luc_pk_xyz na1',
  );
}

async function main(): Promise<void> {
  validateEnv();

  const [, , orgId, fullstoryApiKey, lucentApiKey, regionRaw] = process.argv;
  if (!orgId || !fullstoryApiKey || !lucentApiKey || !regionRaw) {
    usage();
    process.exit(1);
  }

  if (regionRaw !== 'na1' && regionRaw !== 'eu1') {
    console.error(`[add:customer] Invalid region "${regionRaw}" (expected na1 or eu1)`);
    process.exit(1);
  }

  const region = regionRaw as 'na1' | 'eu1';

  const fsOk = await testFullStoryConnection(fullstoryApiKey, region);
  if (!fsOk) {
    console.error('[add:customer] FullStory API key validation failed (testConnection returned false)');
    process.exit(1);
  }

  const ok = await upsert({
    orgId,
    lucentApiKey,
    fullstoryApiKey,
    fullstoryOrgId: orgId,
    fullstoryRegion: region,
  });

  if (!ok) {
    console.error('[add:customer] Supabase upsert failed');
    process.exit(1);
  }

  console.log(`[add:customer] Success — onboarded org "${orgId}" (${region})`);
}

void main().catch((err) => {
  console.error('[add:customer]', err);
  process.exit(1);
});
