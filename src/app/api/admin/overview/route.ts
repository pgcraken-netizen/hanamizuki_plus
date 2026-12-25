import { buildOverview } from '@/lib/overview';
import { addMonths, daysIn, todayJst } from '@/lib/time';
import { requireAdmin } from '@/server/auth';
import { getClients, getMonths, getRecordsBetween, getSettings, getStaff } from '@/server/data';
import { HttpError, api, isMonth } from '@/server/http';

/** 監督・上司のための、6か月分のまとめ */
export const GET = api(async (req) => {
  await requireAdmin();
  const to = new URL(req.url).searchParams.get('month');
  if (!isMonth(to)) throw new HttpError(400, '月を選んでください');
  const months = [-5, -4, -3, -2, -1, 0].map((n) => addMonths(to, n));
  const [rows, staff, clients, records, settings] = await Promise.all([getMonths(months[0], to), getStaff(), getClients(), getRecordsBetween(`${months[0]}-01`, daysIn(to).pop()!), getSettings()]);
  return buildOverview({ months, docs: Object.fromEntries(rows.map((r) => [r.month, r.doc])), staff, clients, records, busyCount: settings.busyCount, today: todayJst() });
});
