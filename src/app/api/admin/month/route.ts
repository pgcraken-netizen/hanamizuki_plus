import { requireAdmin } from '@/server/auth';
import { dropDraft, makeMonth, publicationHistory, publish, restoreVersion } from '@/server/data';
import { HttpError, api, body, isMonth } from '@/server/http';

export const maxDuration = 60;

export const GET = api(async (req) => {
  await requireAdmin();
  const month = new URL(req.url).searchParams.get('month');
  if (!isMonth(month)) throw new HttpError(400, '月を選んでください');
  return { history: await publicationHistory(month) };
});

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const b = await body<{ action: string; month?: string; months?: string[]; reason?: string; version?: number }>(req);
  if (b.action === 'publish') {
    const months = (b.months ?? []).filter(isMonth);
    if (!months.length) throw new HttpError(400, '月を選んでください');
    return publish(months, String(b.reason ?? '').slice(0, 300), admin.name, originOf(req));
  }
  if (!isMonth(b.month)) throw new HttpError(400, '月を選んでください');
  if (b.action === 'create') return makeMonth(b.month, admin.name);
  if (b.action === 'drop') return dropDraft(b.month, admin.name);
  if (b.action === 'restore') return restoreVersion(b.month, Number(b.version), admin.name);
  throw new HttpError(400, '操作が分かりませんでした');
});

const originOf = (req: Request) => req.headers.get('origin') ?? new URL(req.url).origin;
