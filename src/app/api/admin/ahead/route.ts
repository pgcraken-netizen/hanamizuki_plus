import { AHEAD_MONTHS } from '@/lib/ahead';
import { addMonths, monthOf, todayJst } from '@/lib/time';
import type { Ahead } from '@/lib/types';
import { requireAdmin } from '@/server/auth';
import { getAhead, getMonths, listMonths, saveAhead } from '@/server/data';
import { HttpError, api, body } from '@/server/http';

/** 写しのもとになる表と、先の予定 */
export const GET = api(async () => {
  await requireAdmin();
  const now = monthOf(todayJst());
  // 最後に作った表が古くても、そこから写せるようにする
  const last = (await listMonths()).filter((m) => m <= now).pop() ?? now;
  const from = addMonths(last, -3);
  const [months, ahead] = await Promise.all([getMonths(from, addMonths(now, AHEAD_MONTHS)), getAhead(`${from}-01`)]);
  return { docs: Object.fromEntries(months.map((m) => [m.month, m.doc])), ahead };
});

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { put, del } = await body<{ put: Ahead[]; del: string[] }>(req);
  if (!Array.isArray(put) || !Array.isArray(del) || put.length > 3000 || put.some((x) => !x || typeof x !== 'object') || del.some((x) => typeof x !== 'string')) throw new HttpError(400, '送られた内容を読めませんでした');
  return { ahead: await saveAhead(put, del, admin.name) };
});
