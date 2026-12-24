import { surname } from './names';
import { daysIn, monthOf } from './time';
import type { Client, MonthDoc, RecordRow, Staff, Visit, VisitRecord } from './types';

/** その日の距離。メーターの差を使い、なければ直接書いた距離を使う */
export function kmOf(r: Pick<VisitRecord, 'meterStart' | 'meterEnd' | 'km'>): number | null {
  if (r.meterStart !== '' && r.meterEnd !== '') {
    const d = Number(r.meterEnd) - Number(r.meterStart);
    if (d >= 0) return Math.round(d * 10) / 10;
  }
  return r.km !== '' ? Math.round(Number(r.km) * 10) / 10 : null;
}

export interface FormDay {
  date: string;
  rest: string;
  route: string;
  start: string;
  end: string;
  km: number | null;
  toll: number;
}

/** 使用届の1か月分。使わない側の届には「個人車」「社用車」と書く */
export function formDays(kind: 'company' | 'private', month: string, staff: Staff, doc: MonthDoc | undefined, records: RecordRow[]): FormDay[] {
  const mine = new Map(records.filter((r) => r.staffId === staff.id && monthOf(r.date) === month).map((r) => [r.date, r.data]));
  return daysIn(month).map((date) => {
    const r = mine.get(date);
    const plan = doc?.roster[staff.id]?.[date]?.plan;
    const base: FormDay = { date, rest: '', route: '', start: '', end: '', km: null, toll: 0 };
    if (!r) return { ...base, rest: plan === '有' ? '有休' : plan === '－' ? '週休' : '' };
    if (r.car === kind) return { ...base, route: r.route, start: r.rideStart, end: r.rideEnd, km: kmOf(r), toll: Number(r.toll || 0) };
    if (r.car === 'company') return { ...base, route: '社用車' };
    if (r.car === 'private') return { ...base, route: '個人車' };
    if (r.car === 'other') return { ...base, route: r.carNote };
    return plan === '有' ? { ...base, rest: '有休' } : plan === '－' ? { ...base, rest: '週休' } : base;
  });
}

const round1 = (n: number) => Math.round(n * 10) / 10;
export const sumKm = (rows: FormDay[]) => round1(rows.reduce((n, r) => n + (r.km ?? 0), 0));
export const sumToll = (rows: FormDay[]) => rows.reduce((n, r) => n + r.toll, 0);
/** 小数点以下は切り上げ。計算の誤差で1円増えないよう、先に丸める */
export const yenFor = (km: number, per: number) => Math.ceil(Math.round(km * per * 1000) / 1000);

/** 行程表から経路を下書きする（自宅 → 利用者様 → 自宅） */
export function draftRoute(visits: Visit[], clients: Record<string, Pick<Client, 'name'>>) {
  const stops: string[] = [];
  for (const v of [...visits].filter((x) => x.kind === 'visit').sort((a, b) => a.start - b.start)) {
    const name = clients[v.clientId ?? '']?.name;
    if (!name) continue;
    const s = `${surname(name)}様`;
    if (stops[stops.length - 1] !== s) stops.push(s);
  }
  return stops.length ? ['自', ...stops, '自'].join('→') : '';
}

