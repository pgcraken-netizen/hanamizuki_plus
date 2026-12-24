import 'server-only';
import { WD, dayOf, daysIn, monthOf, weekday } from '@/lib/time';
import { formDays, sumKm, sumToll, yenFor } from '@/lib/trips';
import type { MonthDoc, RecordRow, Settings, Staff, Vehicle } from '@/lib/types';
import { XlsxPatch, serial } from './patch';

const km = (n: number) => `${n.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}　km`;
const dayLabel = (d: string, holidays: Record<string, string>, dot: string) => `${WD[weekday(d)]}${holidays[d] ? `${dot}祝` : ''}`;

interface Input {
  month: string;
  staff: Staff;
  doc: MonthDoc | undefined;
  records: RecordRow[];
  holidays: Record<string, string>;
  settings: Settings;
}

/** 個人所有車両使用届 */
export async function kojinXlsx({ month, staff, doc, records, holidays, settings }: Input): Promise<Buffer> {
  const x = await XlsxPatch.open('kojin.xlsx');
  x.set('A5', Number(month.slice(0, 4)));
  x.set('D5', Number(month.slice(5)));
  x.set('H5', staff.name);
  const letters = Array.from('ABCDEFGHIJKLMNO');
  const gray = letters.map((c) => x.styleOf(`${c}8`));
  const white = letters.map((c) => x.styleOf(`${c}9`));
  const grayRoute = x.shrinkStyle(gray[2]);
  const whiteRoute = x.shrinkStyle(white[2]);
  const days = daysIn(month);
  const rows = formDays('private', month, staff, doc, records);
  for (let i = 0; i < 31; i++) {
    const r = 8 + i;
    const d = days[i];
    const shade = !!d && (weekday(d) === 0 || !!holidays[d]);
    letters.forEach((c, k) => x.restyle(`${c}${r}`, (shade ? gray : white)[k]));
    x.set(`A${r}`, d ? serial(d) : null);
    x.set(`B${r}`, d ? dayLabel(d, holidays, '・') : null);
    const row = d ? rows[dayOf(d) - 1] : null;
    x.set(`C${r}`, row ? (row.rest ? `　${row.rest}` : row.route) : null, shade ? grayRoute : whiteRoute);
    x.set(`N${r}`, !d ? null : row?.km != null ? row.km : '　　　　・');
  }
  x.merge(Array.from({ length: 31 }, (_, i) => `C${8 + i}:M${8 + i}`));
  const total = sumKm(rows);
  const yen = yenFor(total, settings.yenPerKm);
  const toll = sumToll(rows);
  x.set('N39', { f: 'TEXT(SUM(N8:N38),"#,##0.0")&"　km"', v: km(total) });
  x.set('N41', { f: `ROUNDUP(ROUND(SUM(N8:N38)*${settings.yenPerKm},4),0)`, v: yen });
  x.set('N43', toll);
  x.set('N45', { f: 'N41+N43', v: yen + toll });
  await x.rename('使用届', staff.name.replace(/[\s　[\]:*?/\\]/g, '').slice(0, 31) || '使用届');
  return x.save();
}

/** 社有車貸与使用届 */
export async function shayouXlsx({ month, staff, doc, records, holidays, vehicle }: Input & { vehicle: Vehicle | undefined }): Promise<Buffer> {
  const x = await XlsxPatch.open('shayou.xlsx');
  x.set('A2', vehicle?.number || '○');
  x.set('C4', `車両No. ${vehicle?.plate ?? ''}`);
  x.set('A5', Number(month.slice(0, 4)));
  x.set('D5', Number(month.slice(5)));
  x.set('I5', staff.name);
  const route = x.shrinkStyle(x.styleOf('E8'));
  const days = daysIn(month);
  const rows = formDays('company', month, staff, doc, records);
  for (let i = 0; i < 31; i++) {
    const r = 8 + i;
    const d = days[i];
    const row = d ? rows[i] : null;
    x.set(`A${r}`, d ? serial(d) : '');
    x.set(`B${r}`, d ? dayLabel(d, holidays, '･') : '');
    if (!row) {
      x.set(`L${r}`, null);
      continue;
    }
    x.set(`C${r}`, row.rest || row.start);
    x.set(`E${r}`, row.route, route);
    x.set(`K${r}`, row.end);
    if (row.km != null) x.set(`L${r}`, row.km);
  }
  const total = sumKm(rows);
  x.set('L39', { f: 'TEXT(SUM(L8:L38),"#,##0.0")&"　km"', v: km(total) });
  const meter = records.filter((x2) => x2.data.car === 'company' && x2.data.meterEnd && monthOf(x2.date) === month).sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (meter) x.set('J41', Number(meter.data.meterEnd));
  x.set('J42', sumToll(rows));
  (vehicle?.oil ?? []).slice(-4).forEach((o, i) => {
    x.set(`C${41 + i}`, `${o.km}　km`);
    if (o.date) x.set(`G${41 + i}`, `${Number(o.date.slice(5, 7))}／${Number(o.date.slice(8, 10))}`);
  });
  // 「祝日」シートを、アプリの祝日に合わせる（色付けの条件がこのシートを見ている）
  const extra = Object.entries(holidays).filter(([d]) => d.slice(0, 4) >= month.slice(0, 4));
  await x.editFile('xl/worksheets/sheet5.xml', (s) => {
    const style = /<c r="A2"[^>]*\bs="(\d+)"/.exec(s)?.[1] ?? '0';
    const first = /<row r="1"[\s\S]*?<\/row>/.exec(s)?.[0] ?? '';
    const body = extra.map(([d, n], i) => `<row r="${i + 2}"><c r="A${i + 2}" s="${style}"><v>${serial(d)}</v></c><c r="B${i + 2}" t="inlineStr"><is><t>${n}</t></is></c></row>`).join('');
    return s.replace(/<sheetData>[\s\S]*<\/sheetData>/, `<sheetData>${first}${body}</sheetData>`).replace(/<dimension\b[^>]*\/>/, '');
  });
  const no = vehicle?.number ?? '';
  await x.rename('原本', `${no}${staff.short}`.replace(/[[\]:*?/\\]/g, '').slice(0, 31) || '使用届');
  return x.save();
}
