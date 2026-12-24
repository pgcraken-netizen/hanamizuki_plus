import { buildNames } from '@/lib/engine';
import { kinmuSheet, kouteiSheet } from '@/lib/sheet';
import { md, mondayOf, mondaysIn, monthOf, weekDates } from '@/lib/time';
import { requireAdmin } from '@/server/auth';
import { getClients, getHolidays, getMonths, getRecords, getSettings, getStaff, getVehicles } from '@/server/data';
import { kojinXlsx, shayouXlsx } from '@/server/excel/forms';
import { sheetXlsx } from '@/server/excel/sheet';
import { HttpError, api, isDate, isMonth } from '@/server/http';

export const maxDuration = 60;

const xlsx = (buf: Buffer, name: string) =>
  new Response(new Uint8Array(buf), {
    headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="hanamizuki.xlsx"; filename*=UTF-8''${encodeURIComponent(`${name}.xlsx`)}`, 'Cache-Control': 'no-store' },
  });
const dash = (d: string) => md(d).replace('/', '-');

export const GET = api(async (req) => {
  await requireAdmin();
  const p = new URL(req.url).searchParams;
  const type = p.get('type');
  const month = p.get('month');
  const d = p.get('d');

  if (type === 'week' || type === 'weeks' || type === 'day') {
    if (type === 'weeks' ? !isMonth(month) : !isDate(d)) throw new HttpError(400, '日付を選んでください');
    const mondays = type === 'weeks' ? mondaysIn(month!) : [mondayOf(d!)];
    const last = weekDates(mondays[mondays.length - 1])[5];
    const docs = Object.fromEntries((await getMonths(monthOf(mondays[0]), monthOf(last))).map((m) => [m.month, m.doc]));
    const names = buildNames(await getStaff(), await getClients());
    const sheets = mondays.map((m) => kouteiSheet(docs, names, m, type === 'day' ? { days: [d!] } : {}));
    return xlsx(await sheetXlsx(sheets), type === 'weeks' ? `行程表_${month}` : `行程表_${dash(d!)}`);
  }
  if (!isMonth(month)) throw new HttpError(400, '月を選んでください');
  const [row] = await getMonths(month, month);
  if (type === 'kinmu') {
    if (!row) throw new HttpError(404, 'この月の表はまだありません');
    return xlsx(await sheetXlsx([kinmuSheet(row.doc, buildNames(await getStaff(), await getClients()), await getHolidays())]), `勤務表_${month}`);
  }
  if (type === 'kojin' || type === 'shayou') {
    const staff = (await getStaff()).find((s) => s.id === p.get('staff'));
    if (!staff) throw new HttpError(404, '職員を選んでください');
    const records = (await getRecords(month)).filter((r) => r.staffId === staff.id);
    const input = { month, staff, doc: row?.doc, records, holidays: await getHolidays(), settings: await getSettings() };
    if (type === 'kojin') return xlsx(await kojinXlsx(input), `個人車使用届_${month}_${staff.short}`);
    const vehicles = await getVehicles();
    const used = records.find((r) => r.data.car === 'company' && r.data.vehicleId)?.data.vehicleId;
    const asked = p.get('vehicle');
    const vehicle = vehicles.find((v) => v.id === (asked || used || staff.vehicleId)) ?? vehicles.find((v) => v.staffId === staff.id);
    return xlsx(await shayouXlsx({ ...input, vehicle }), `社有車使用届_${month}_${staff.short}`);
  }
  throw new HttpError(400, '出力の種類が分かりませんでした');
});
