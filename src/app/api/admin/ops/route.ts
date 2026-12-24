import type { Op } from '@/lib/types';
import { requireAdmin } from '@/server/auth';
import { saveOps } from '@/server/data';
import { HttpError, api, body, isMonth } from '@/server/http';

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { month, rev, ops } = await body<{ month: string; rev: number; ops: Op[] }>(req);
  if (!isMonth(month) || !Array.isArray(ops)) throw new HttpError(400, '送られた内容を読めませんでした');
  return saveOps(month, Number(rev), ops, admin.name);
});
