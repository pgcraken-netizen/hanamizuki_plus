import { isBuilt } from './ahead';
import { jobOf } from './defaults';
import { isActive } from './engine';
import { kmOf } from './trips';
import { daysIn } from './time';
import type { Client, MonthDoc, RecordRow, Staff } from './types';

export interface Work {
  visits: number;
  minutes: number;
  /** 出勤の印がある日と、訪問のある日 */
  days: number;
  /** 設定の件数以上になった日 */
  busy: number;
  /** 訪問先から次の訪問先までの直線の合計（km） */
  km: number;
  /** 予実記録に書かれた、車で走った距離（km） */
  carKm: number;
  /** 車の距離が書かれた日 */
  carDays: number;
  /** 記録すべき日と、記録のある日 */
  due: number;
  recorded: number;
  changed: number;
}
export interface Person { id: string; name: string; job: string; license: Staff['license'] }
export interface LongDay { staffId: string; date: string; km: number; stops: string[] }
export interface Hint { from: string; to: string; fromRate: number; toRate: number; move: number; shared: number }
export interface Overview {
  months: string[];
  /** 表のある月 */
  made: string[];
  people: Person[];
  work: Record<string, Record<string, Work>>;
  longDays: LongDay[];
  hints: Hint[];
  /** 地図の場所がなく、距離に入っていない利用者様（選んだ月） */
  noPlace: number;
}

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
export function straightKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const zero = (): Work => ({ visits: 0, minutes: 0, days: 0, busy: 0, km: 0, carKm: 0, carDays: 0, due: 0, recorded: 0, changed: 0 });

interface Input { months: string[]; docs: Record<string, MonthDoc>; staff: Staff[]; clients: Client[]; records: RecordRow[]; busyCount: number; today: string }

/** 月ごと・職員ごとの仕事量と移動をまとめる。最後の月がくらべる月 */
export function buildOverview({ months, docs, staff, clients, records, busyCount, today }: Input): Overview {
  const place = new Map(clients.filter((c) => c.lat !== null && c.lng !== null).map((c) => [c.id, { lat: c.lat!, lng: c.lng! }]));
  const cname = new Map(clients.map((c) => [c.id, c.name]));
  const made = months.filter((m) => isBuilt(docs[m]));
  const last = months[months.length - 1];
  const work: Overview['work'] = {};
  const longDays: LongDay[] = [];
  const noPlace = new Set<string>();
  const rec = new Map(records.map((r) => [`${r.staffId}/${r.date}`, r.data]));
  for (const m of months) {
    const row: Record<string, Work> = (work[m] = {});
    const doc = made.includes(m) ? docs[m] : undefined;
    for (const s of staff) {
      const w = zero();
      const by = new Map<string, MonthDoc['visits']>();
      for (const v of doc?.visits ?? []) if (v.kind === 'visit' && v.staffId === s.id) by.set(v.date, [...(by.get(v.date) ?? []), v]);
      for (const d of daysIn(m)) {
        const list = (by.get(d) ?? []).sort((a, b) => a.start - b.start);
        const on = list.length > 0 || (isActive(s, d) && ['○', '△', '▽'].includes(doc?.roster[s.id]?.[d]?.plan ?? ''));
        if (on) w.days++;
        w.visits += list.length;
        for (const v of list) w.minutes += v.end - v.start;
        if (list.length >= busyCount) w.busy++;
        let km = 0;
        let prev: { lat: number; lng: number } | undefined;
        const stops: string[] = [];
        for (const v of list) {
          const p = place.get(v.clientId ?? '');
          if (!p) {
            if (m === last && v.clientId) noPlace.add(v.clientId);
            continue;
          }
          if (prev) km += straightKm(prev, p);
          prev = p;
          stops.push(cname.get(v.clientId!) ?? '');
        }
        w.km += km;
        if (m === last && km >= 1) longDays.push({ staffId: s.id, date: d, km: r1(km), stops });
        const r = rec.get(`${s.id}/${d}`);
        if (list.length && d < today) w.due++;
        if (r) {
          if (list.length && d < today) w.recorded++;
          if (r.diff === 'changed') w.changed++;
          const k = r.car === 'company' || r.car === 'private' ? kmOf(r) : null;
          if (k !== null) {
            w.carKm += k;
            w.carDays++;
          }
        }
      }
      if (w.visits || w.days || w.carDays || w.changed) row[s.id] = { ...w, km: r1(w.km), carKm: r1(w.carKm) };
    }
  }
  const people = staff.filter((s) => months.some((m) => work[m][s.id]?.visits || work[m][s.id]?.carDays)).map((s) => ({ id: s.id, name: s.short || s.name, job: jobOf(s), license: s.license }));
  return { months, made, people, work, longDays: longDays.sort((a, b) => b.km - a.km).slice(0, 6), hints: made.includes(last) ? levelHints(people, work[last], docs[last]) : [], noPlace: noPlace.size };
}

/** 同じ職種どうしで、1出勤日あたりの件数がいちばん離れている2人を見つける */
export function levelHints(people: Person[], work: Record<string, Work>, doc: MonthDoc): Hint[] {
  const out: Hint[] = [];
  for (const license of ['Ns', 'OT', 'other'] as const) {
    const list = people.filter((p) => p.license === license && work[p.id]?.days && work[p.id].visits).map((p) => ({ id: p.id, rate: work[p.id].visits / work[p.id].days, w: work[p.id] })).sort((a, b) => b.rate - a.rate);
    const [a, b] = [list[0], list[list.length - 1]];
    if (list.length < 2 || a.rate - b.rate < 0.8) continue;
    // 移したあとの1日あたりが同じになる件数
    const move = Math.round((a.w.visits * b.w.days - b.w.visits * a.w.days) / (a.w.days + b.w.days));
    const mine = new Set(doc.visits.filter((v) => v.kind === 'visit' && v.staffId === a.id && v.clientId).map((v) => v.clientId!));
    if (move > 0) out.push({ from: a.id, to: b.id, fromRate: r1(a.rate), toRate: r1(b.rate), move, shared: [...mine].filter((c) => doc.compat[c]?.ok[b.id] === 'ok').length });
  }
  return out;
}

export type Measure = 'visits' | 'minutes' | 'km' | 'carKm';
/** くらべる値。avg は、その値がある人の平均 */
export function ranking(o: Overview, month: string, key: Measure, perDay: boolean) {
  const val = (m: string, id: string): number | null => {
    const w = o.work[m]?.[id];
    if (!w || (key === 'carKm' ? !w.carDays : !w.visits)) return null;
    const base = key === 'minutes' ? w.minutes / 60 : w[key];
    const days = key === 'carKm' ? w.carDays : w.days;
    return r1(perDay ? base / Math.max(1, days) : base);
  };
  const i = o.months.indexOf(month);
  const prev = o.months[i - 1];
  const rows = o.people.flatMap((p) => {
    const v = val(month, p.id);
    return v === null ? [] : [{ ...p, value: v, before: prev && (key === 'carKm' || o.made.includes(prev)) ? val(prev, p.id) : null }];
  }).sort((a, b) => b.value - a.value);
  return { rows, avg: rows.length ? r1(rows.reduce((n, r) => n + r.value, 0) / rows.length) : 0 };
}

export const totalOf = (o: Overview, month: string, key: Measure) => r1(Object.values(o.work[month] ?? {}).reduce((n, w) => n + (key === 'minutes' ? w.minutes / 60 : w[key]), 0));
