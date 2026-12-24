import type { ImportWeek } from '@/lib/importer';
import { requireAdmin } from '@/server/auth';
import { importWeeks } from '@/server/data';
import { HttpError, api, body, isDate } from '@/server/http';

export const maxDuration = 60;

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { weeks } = await body<{ weeks: ImportWeek[] }>(req);
  if (!Array.isArray(weeks) || weeks.length > 30 || weeks.some((w) => !isDate(w?.monday) || !Array.isArray(w.items) || !Array.isArray(w.rows) || !Array.isArray(w.conference))) throw new HttpError(400, '取り込む週は、1回に30週までにしてください');
  return importWeeks(weeks, admin.name);
});
