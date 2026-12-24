import { hasAdmin } from '@/server/auth';
import { databaseUrl } from '@/server/db';
import { api } from '@/server/http';

export const dynamic = 'force-dynamic';

/** つながり具合だけを返す。中身や接続先は出さない */
export const GET = api(async () => {
  if (!databaseUrl()) return { app: 'ok', database: 'none' };
  try {
    return { app: 'ok', database: 'ok', region: /(ap|us|eu|sa|ca)-[a-z]+-\d/.exec(databaseUrl())?.[0] ?? '', ready: await hasAdmin() };
  } catch (e) {
    console.error(e);
    return { app: 'ok', database: 'error' };
  }
});
