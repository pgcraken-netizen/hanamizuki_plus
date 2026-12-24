import { addMonths, monthOf, todayJst } from '@/lib/time';
import { requireAdmin } from '@/server/auth';
import { getClients, getHolidays, getMonths, getSettings, getStaff, getVehicles, latestPublications, listMonths } from '@/server/data';
import { api, isMonth } from '@/server/http';

export const GET = api(async (req) => {
  const admin = await requireAdmin();
  const asked = new URL(req.url).searchParams.get('month');
  const month = isMonth(asked) ? asked : monthOf(todayJst());
  const span = [-1, 0, 1].map((n) => addMonths(month, n));
  const [staff, clients, vehicles, settings, holidays, months, allMonths, pubs] = await Promise.all([
    getStaff(), getClients(), getVehicles(), getSettings(), getHolidays(), getMonths(addMonths(month, -3), addMonths(month, 1)), listMonths(), latestPublications(span),
  ]);
  return { admin, today: todayJst(), month, staff, clients, vehicles, settings, holidays, months, allMonths, published: Object.fromEntries(pubs.map((p) => [p.month, p.doc])) };
});
