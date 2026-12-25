import { databaseUrl, peek } from '@/server/db';
import { api } from '@/server/http';

export const dynamic = 'force-dynamic';

/** つながり具合だけを返す。中身や接続先は出さず、表も作らない */
export const GET = api(async () => {
  if (!databaseUrl()) return { app: 'ok', database: 'none' };
  try {
    return { app: 'ok', database: 'ok', region: /(ap|us|eu|sa|ca)-[a-z]+-\d/.exec(databaseUrl())?.[0] ?? '', ...(await peek()) };
  } catch (e) {
    console.error(e);
    return { app: 'ok', database: 'error' };
  }
});
