import type { StaffRecordView } from '@/lib/staffView';
import { addDays, monthOf, todayJst } from '@/lib/time';
import { draftRoute } from '@/lib/trips';
import { cleanRecord, getRecord, getStaff, getVehicles, lastMeter, latestPublications, saveRecord } from '@/server/data';
import { HttpError, api, body, isDate } from '@/server/http';
import { checkShare } from '@/server/staff';

type Ctx = { params: Promise<{ token: string }> };

async function check(token: string, staffId: unknown, date: unknown) {
  await checkShare(token);
  if (!isDate(date) || typeof staffId !== 'string') throw new HttpError(400, 'お名前と日付を選んでください');
  const s = (await getStaff()).find((x) => x.id === staffId);
  if (!s) throw new HttpError(404, 'お名前が見つかりません');
  return { staff: s, date };
}

/** 選んだ人の、選んだ日の記入だけを返す */
export const GET = api<Ctx>(async (req, { params }) => {
  const p = new URL(req.url).searchParams;
  const { staff, date } = await check((await params).token, p.get('staff'), p.get('date'));
  const [record, meter, vehicles, [pub]] = await Promise.all([getRecord(staff.id, date), lastMeter(staff.id, date), getVehicles(), latestPublications([monthOf(date)])]);
  const mine = pub?.doc.visits.filter((v) => v.date === date && v.staffId === staff.id) ?? [];
  const out: StaffRecordView = {
    record: record?.data ?? null,
    lastMeter: meter,
    vehicles: vehicles.filter((v) => v.active).map((v) => ({ id: v.id, number: v.number, plate: v.plate, staffId: v.staffId || (staff.vehicleId === v.id ? staff.id : '') })),
    route: pub ? draftRoute(mine, pub.names.clients) : '',
  };
  return out;
});

export const POST = api<Ctx>(async (req, { params }) => {
  const b = await body<{ staffId: string; date: string; data: unknown }>(req);
  const { staff, date } = await check((await params).token, b.staffId, b.date);
  const today = todayJst();
  if (date > today) throw new HttpError(400, 'まだ来ていない日には記入できません');
  if (date < addDays(today, -62)) throw new HttpError(400, '2か月より前の分は、管理者にお知らせください');
  await saveRecord(staff.id, date, cleanRecord(b.data), staff.short);
});
