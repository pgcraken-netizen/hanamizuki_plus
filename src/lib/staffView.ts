import type { Change, MonthDoc, Names, Publication, Settings, Vehicle, VisitRecord } from './types';

/** 従業員のページに送るデータ。ここにない項目は、サーバーから外に出ない */
export interface StaffView {
  today: string;
  docs: Record<string, MonthDoc>;
  names: Names;
  /** 訪問先の地図の場所 */
  places: Record<string, { lat: number; lng: number }>;
  station: { name: string; lat: number | null; lng: number | null };
  holidays: Record<string, string>;
  updates: { month: string; version: number; at: string; by: string; reason: string; changes: Change[] }[];
}

export interface StaffRecordView {
  record: VisitRecord | null;
  lastMeter: { end: string; car: string } | null;
  vehicles: Pick<Vehicle, 'id' | 'number' | 'plate' | 'staffId'>[];
  route: string;
}

/** 正式保存した表から、従業員に見せてよい項目だけを写す（相性・メモ・確認の印は写さない） */
export function publicDoc(doc: MonthDoc): MonthDoc {
  return {
    month: doc.month,
    visits: doc.visits.map((v) => ({
      id: v.id, date: v.date, start: v.start, end: v.end, kind: v.kind, staffId: v.staffId, fromStaffId: v.fromStaffId ?? null, clientId: v.clientId ?? null,
      ...(v.title ? { title: v.title } : {}), ...(v.color ? { color: v.color } : {}), ...(v.star ? { star: true } : {}), ...(v.support ? { support: true } : {}), ...(v.red ? { red: true } : {}), ...(v.note ? { note: v.note } : {}),
    })),
    roster: Object.fromEntries(Object.entries(doc.roster).map(([s, row]) => [s, Object.fromEntries(Object.entries(row).map(([d, c]) => [d, { plan: c.plan, ...(c.actual ? { actual: c.actual } : {}), ...(c.strong ? { strong: true } : {}) }]))])),
    compat: {},
    conference: doc.conference,
    weekRevs: doc.weekRevs,
    memo: '',
  };
}

export function buildStaffView(pubs: Publication[], places: StaffView['places'], settings: Settings, holidays: Record<string, string>, today: string): StaffView {
  const names: Names = { staff: {}, clients: {} };
  const used = new Set(pubs.flatMap((p) => p.doc.visits.map((v) => v.clientId)));
  for (const p of [...pubs].sort((a, b) => a.month.localeCompare(b.month))) {
    for (const [id, s] of Object.entries(p.names.staff)) if (p.doc.roster[id]) names.staff[id] = { short: s.short, name: s.short, license: s.license, color: s.color, sort: s.sort, tint: s.tint, workdays: s.workdays, workTo: s.workTo, inRoster: s.inRoster, rosterSort: s.rosterSort };
    for (const [id, c] of Object.entries(p.names.clients)) if (used.has(id)) names.clients[id] = { name: c.name, color: c.color };
  }
  return {
    today,
    docs: Object.fromEntries(pubs.map((p) => [p.month, publicDoc(p.doc)])),
    names,
    places: Object.fromEntries(Object.entries(places).filter(([id]) => used.has(id))),
    station: { name: settings.stationName, lat: settings.stationLat, lng: settings.stationLng },
    holidays: Object.fromEntries(Object.entries(holidays).filter(([d]) => pubs.some((p) => p.month === d.slice(0, 7)))),
    updates: pubs.map((p) => ({ month: p.month, version: p.version, at: p.publishedAt, by: p.publishedBy, reason: p.version > 1 ? p.reason : '', changes: p.version > 1 ? p.changes : [] })),
  };
}
