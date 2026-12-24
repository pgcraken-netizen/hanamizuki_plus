import { requireAdmin } from '@/server/auth';
import { cleanRecord, getRecords, recordHistory, saveRecord } from '@/server/data';
import { HttpError, api, body, isDate, isMonth } from '@/server/http';

export const GET = api(async (req) => {
  await requireAdmin();
  const p = new URL(req.url).searchParams;
  const month = p.get('month');
  if (isMonth(month)) return { records: await getRecords(month) };
  const date = p.get('date');
  const staff = p.get('staff');
  if (isDate(date) && staff) return { history: await recordHistory(staff, date) };
  throw new HttpError(400, '月を選んでください');
});

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const b = await body<{ staffId: string; date: string; data: unknown }>(req);
  if (!isDate(b.date) || typeof b.staffId !== 'string' || !b.staffId) throw new HttpError(400, '日付と職員を選んでください');
  await saveRecord(b.staffId, b.date, cleanRecord(b.data), `管理者 ${admin.name}`);
});
