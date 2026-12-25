import 'server-only';
import { gunzipSync, gzipSync } from 'node:zlib';
import holidayJp from '@holiday-jp/holiday_jp';
import type { PoolClient } from 'pg';
import { defaultSettings } from '@/lib/defaults';
import { AHEAD_MONTHS } from '@/lib/ahead';
import { applyOps, buildNames, createMonth, markPublished, syncClient, syncStaff, type Ctx } from '@/lib/engine';
import { holidayMap, parseHolidayCsv } from '@/lib/holidays';
import type { ImportWeek } from '@/lib/importer';
import { applyWeeks } from '@/lib/importApply';
import { firstPublishText, lineText } from '@/lib/line';
import { addMonths, daysIn, mondayOf, monthOf, stampJst, todayJst } from '@/lib/time';
import type { Ahead, AheadSpot, Change, Client, Holiday, MonthDoc, MonthRow, Names, Op, Publication, RecordRow, Settings, Staff, Vehicle, VisitRecord } from '@/lib/types';
import { randomToken } from './auth';
import { q, tx } from './db';
import { HttpError, isDate } from './http';

type Q = <T>(sql: string, args?: unknown[]) => Promise<T[]>;
const on = (c: PoolClient): Q => async (sql, args = []) => (await c.query(sql, args)).rows;

/* ---------- 設定・祝日 ---------- */

export async function getSettings(): Promise<Settings> {
  const [row] = await q<{ value: Settings }>("select value from hana.settings where key = 'main'");
  if (row) return { ...defaultSettings(), ...row.value };
  const value = { ...defaultSettings(), shareToken: randomToken(24) };
  await q("insert into hana.settings (key, value) values ('main', $1) on conflict do nothing", [value]);
  const [again] = await q<{ value: Settings }>("select value from hana.settings where key = 'main'");
  return { ...defaultSettings(), ...again.value };
}

export async function saveSettings(patch: Partial<Settings>, by: string) {
  const value = { ...(await getSettings()), ...patch };
  await q("insert into hana.settings (key, value) values ('main', $1) on conflict (key) do update set value = $1, updated_at = now()", [value]);
  await audit(by, '設定を変更');
  return value;
}

const CSV = 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv';

/** 内閣府の祝日を30日ごとに読み直す。読めないときは手元の一覧を使う */
export async function getHolidays(): Promise<Record<string, string>> {
  const y = new Date().getUTCFullYear();
  const bundled: Holiday[] = holidayJp.between(new Date(y - 2, 0, 1), new Date(y + 3, 11, 31)).map((h) => {
    const d = new Date(h.date);
    return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, name: h.name };
  });
  const base = holidayMap(bundled);
  const [row] = await q<{ value: Holiday[]; old: boolean }>("select value, updated_at < now() - interval '30 days' as old from hana.settings where key = 'holidays'");
  if (row && !row.old) return merge(base, row.value);
  let list = row?.value ?? [];
  try {
    const res = await fetch(CSV, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (res.ok) {
      const got = parseHolidayCsv(await res.arrayBuffer()).filter((h) => h.date >= `${y - 2}`);
      if (got.length) list = got;
    }
  } catch {
    /* 手元の一覧で続ける。次に開いたときにもう一度読む */
    if (!row) return base;
  }
  await q("insert into hana.settings (key, value) values ('holidays', $1::jsonb) on conflict (key) do update set value = $1::jsonb, updated_at = now()", [JSON.stringify(list)]);
  return merge(base, list);
}

/** 内閣府の一覧がある年は、その年をまるごと内閣府のものにする */
function merge(base: Record<string, string>, list: Holiday[]) {
  const years = new Set(list.map((h) => h.date.slice(0, 4)));
  return { ...Object.fromEntries(Object.entries(base).filter(([d]) => !years.has(d.slice(0, 4)))), ...holidayMap(list) };
}

export const audit = (by: string, action: string, detail = '') => q('insert into hana.audit (by, action, detail) values ($1, $2, $3)', [by, action, detail]);

/* ---------- 名簿 ---------- */

export type Kind = 'staff' | 'clients' | 'vehicles';
const bySort = <T extends { sort?: number }>(a: T, b: T) => (a.sort ?? 0) - (b.sort ?? 0);

async function list<T extends { sort?: number }>(kind: Kind, run: Q = q): Promise<T[]> {
  return (await run<{ data: T }>(`select data from hana.${kind}`)).map((r) => r.data).sort(bySort);
}
export const getStaff = (run?: Q) => list<Staff>('staff', run);
export const getClients = (run?: Q) => list<Client>('clients', run);
export const getVehicles = (run?: Q) => list<Vehicle & { sort?: number }>('vehicles', run);

const put = (run: Q, kind: Kind, id: string, data: unknown) => run(`insert into hana.${kind} (id, data) values ($1, $2) on conflict (id) do update set data = $2, updated_at = now()`, [id, data]);

export interface Batch { staff: Staff[]; clients: Client[]; vehicles: Vehicle[] }

export async function saveEntity(kind: Kind, data: Staff | Client | Vehicle, by: string) {
  await dailyBackup();
  const changed = await putAll({ staff: [], clients: [], vehicles: [], [kind]: [data] }, by);
  await audit(by, `名簿を変更（${kind}）`, data.id);
  return changed;
}

/** Excel から読んだ名簿をまとめて入れる。全部入るか、何も変わらないかのどちらか */
export async function saveRoster(batch: Batch, by: string) {
  await dailyBackup('名簿をExcelから入れる前');
  const changed = await putAll(batch, by);
  await audit(by, '名簿をExcelから登録', `職員${batch.staff.length}・利用者様${batch.clients.length}・車${batch.vehicles.length}`);
  return changed;
}

async function putAll({ staff, clients, vehicles }: Batch, by: string) {
  const today = todayJst();
  return tx(async (c) => {
    const run = on(c);
    for (const x of staff) await put(run, 'staff', x.id, x);
    for (const x of clients) await put(run, 'clients', x.id, x);
    for (const x of vehicles) await put(run, 'vehicles', x.id, x);
    if (!staff.length && !clients.length) return [];
    // 在籍やお休み期間の変更を、今日からあとの作成中の表に反映する
    const rows = await run<{ month: string; doc: MonthDoc }>('select month, doc from hana.months where month >= $1 order by month for update', [monthOf(today)]);
    const out: string[] = [];
    for (const r of rows) {
      const next = clients.reduce((d, x) => syncClient(d, x, today), staff.reduce((d, x) => syncStaff(d, x, today), r.doc));
      if (next === r.doc) continue;
      await run('update hana.months set doc = $2, rev = rev + 1, updated_at = now(), updated_by = $3 where month = $1', [r.month, next, by]);
      out.push(r.month);
    }
    return out;
  });
}

/** 地図の場所を入れる。address が付くもの（自動で探したもの）は、人が直した場所を上書きしない */
export async function savePins(pins: { id: string; lat: number; lng: number; address?: string }[], homes: typeof pins = []) {
  await tx(async (c) => {
    for (const p of homes) await c.query("update hana.staff set data = data || jsonb_build_object('homeLat', $2::float8, 'homeLng', $3::float8), updated_at = now() where id = $1 and data->>'homeLat' is null and data->>'homeAddress' = $4", [p.id, p.lat, p.lng, p.address ?? '']);
    for (const p of pins) await c.query("update hana.clients set data = data || jsonb_build_object('lat', $2::float8, 'lng', $3::float8), updated_at = now() where id = $1 and ($4::text is null or (data->>'lat' is null and data->>'address' = $4))", [p.id, p.lat, p.lng, p.address ?? null]);
  });
}

/* ---------- 月 ---------- */

interface MonthSql {
  month: string;
  doc: MonthDoc;
  rev: number;
  created_at: Date;
  created_by: string;
  version: number | null;
  published_at: Date | null;
  published_by: string | null;
}

const MONTH_SQL = `select m.month, m.doc, m.rev, m.created_at, m.created_by, p.version, p.published_at, p.published_by
  from hana.months m left join lateral (select version, published_at, published_by from hana.publications where month = m.month order by version desc limit 1) p on true`;

const toRow = (r: MonthSql): MonthRow => ({
  month: r.month, doc: r.doc, rev: r.rev, createdAt: r.created_at.toISOString(), createdBy: r.created_by,
  publishedVersion: r.version ?? 0, publishedAt: r.published_at?.toISOString() ?? null, publishedBy: r.published_by,
});

export const getMonths = async (from: string, to: string) => (await q<MonthSql>(`${MONTH_SQL} where m.month between $1 and $2 order by m.month`, [from, to])).map(toRow);
export const listMonths = async () => (await q<{ month: string }>('select month from hana.months order by month')).map((r) => r.month);

export async function saveOps(month: string, rev: number, ops: Op[], by: string): Promise<{ rev: number; doc?: MonthDoc }> {
  await dailyBackup();
  return tx(async (c) => {
    const { rows } = await c.query('select doc, rev from hana.months where month = $1 for update', [month]);
    if (!rows.length) throw new HttpError(404, 'この月の表はまだありません');
    const doc = applyOps(rows[0].doc, ops);
    const next = rows[0].rev + 1;
    await c.query('update hana.months set doc = $2, rev = $3, updated_at = now(), updated_by = $4 where month = $1', [month, doc, next, by]);
    // ほかの管理者の変更が先に入っていたときは、合わせた結果を返す
    return rows[0].rev === rev ? { rev: next } : { rev: next, doc };
  });
}

async function buildCtx(run: Q, months: [string, string]): Promise<Ctx> {
  const docs = Object.fromEntries((await run<{ month: string; doc: MonthDoc }>('select month, doc from hana.months where month between $1 and $2', months)).map((r) => [r.month, r.doc]));
  return { staff: await getStaff(run), clients: await getClients(run), docs, holidays: await getHolidays(), settings: await getSettings() };
}

export async function makeMonth(month: string, by: string) {
  await dailyBackup();
  const ctx = await buildCtx(q, [addMonths(month, -3), addMonths(month, -1)]);
  if (!ctx.staff.some((s) => s.name)) throw new HttpError(400, '先に職員の名簿を登録してください');
  // 名簿と相性を確かめてから予定を作るので、はじめは勤務の印だけを入れておく
  const doc: MonthDoc = { ...createMonth(ctx, month), visits: [], prep: true };
  const rows = await q('insert into hana.months (month, doc, created_by, updated_by) values ($1, $2, $3, $3) on conflict do nothing returning month', [month, doc, by]);
  if (!rows.length) throw new HttpError(409, 'この月の表はもうあります');
  await audit(by, '月の表を作成', month);
}

export async function dropDraft(month: string, by: string) {
  await dailyBackup('作り直す前');
  await tx(async (c) => {
    if ((await c.query('select 1 from hana.publications where month = $1 limit 1', [month])).rowCount) throw new HttpError(409, '確定した月は、作り直せません');
    await c.query('delete from hana.months where month = $1', [month]);
  });
  await audit(by, '作成中の表を消して作り直し', month);
}

/* ---------- 先の予定 ---------- */

/** from から後に効く、先の予定 */
export const getAhead = async (from: string, to = '9999-12-31') => (await q<{ data: Ahead }>('select data from hana.ahead where day between $1 and $2 order by day, id', [from, to])).map((r) => r.data);

const KINDS = ['visit', 'clerk', 'office', 'meeting', 'training', 'sales', 'other', 'off', 'free'];

function cleanSpot(x: unknown): Partial<AheadSpot> {
  const v = (x ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (isDate(v.date)) out.date = v.date;
  for (const k of ['start', 'end']) if (Number.isInteger(v[k]) && (v[k] as number) >= 0 && (v[k] as number) <= 1440) out[k] = v[k];
  if (KINDS.includes(String(v.kind))) out.kind = v.kind;
  for (const k of ['staffId', 'clientId']) if (v[k] === null || (typeof v[k] === 'string' && v[k])) out[k] = v[k] === null ? null : String(v[k]).slice(0, 60);
  for (const [k, n] of [['title', 40], ['note', 200]] as const) if (typeof v[k] === 'string') out[k] = v[k].slice(0, n);
  for (const k of ['star', 'support']) if (typeof v[k] === 'boolean') out[k] = v[k];
  return out as Partial<AheadSpot>;
}
const whole = (s: Partial<AheadSpot>) => s.date !== undefined && s.start !== undefined && s.end !== undefined && s.kind !== undefined && s.end > s.start;

export async function saveAhead(put: Ahead[], del: string[], by: string) {
  const at = new Date().toISOString();
  const limit = daysIn(addMonths(monthOf(todayJst()), AHEAD_MONTHS + 1)).pop()!;
  const rows = put.map((x) => {
    const was = x.was ? cleanSpot(x.was) : null;
    const item = { id: String(x.id ?? ''), was, set: cleanSpot(x.set), ...(x.cancel === true ? { cancel: true } : {}), state: x.state, memo: String(x.memo ?? '').slice(0, 200), once: x.once !== false, at, by } as Ahead;
    const goal = { ...item.was, ...item.set };
    if (!/^plan_[a-z0-9]{4,40}$/.test(item.id) || !['unchecked', 'tentative', 'fixed'].includes(item.state) || (was && !whole(was)) || !whole(goal) || goal.date! > limit) throw new HttpError(400, '予定の内容を読めませんでした');
    return { id: item.id, day: was && was.date! < goal.date! ? was.date : goal.date, data: item };
  });
  await dailyBackup();
  await tx(async (c) => {
    if (del.length) await c.query('delete from hana.ahead where id = any($1)', [del]);
    if (rows.length) await c.query('insert into hana.ahead (id, day, data) select id, day, data from jsonb_to_recordset($1::jsonb) as r(id text, day date, data jsonb) on conflict (id) do update set day = excluded.day, data = excluded.data', [JSON.stringify(rows)]);
    await c.query('insert into hana.audit (by, action, detail) values ($1, $2, $3)', [by, '先の予定を変更', `${rows.length}件・取り消し${del.length}件`]);
  });
  return rows.map((r) => r.data);
}

/* ---------- 本人だけの自宅の場所 ---------- */

/** 本人用リンクの鍵。renew で作り直すと、前のリンクは使えなくなる */
export async function homeKey(staffId: string, renew: boolean, by: string) {
  if (!(await getStaff()).some((s) => s.id === staffId)) throw new HttpError(404, 'この職員は名簿にいません');
  const [row] = await q<{ token: string }>(`insert into hana.home_keys (staff_id, token) values ($1, $2) on conflict (staff_id) do update set token = ${renew ? 'excluded.token' : 'hana.home_keys.token'}, updated_at = now() returning token`, [staffId, randomToken(24)]);
  await audit(by, renew ? '本人用リンクを作り直し' : '本人用リンクを表示', staffId);
  return row.token;
}

export const homeKeyOf = async (staffId: string) => (await q<{ token: string }>('select token from hana.home_keys where staff_id = $1', [staffId]))[0]?.token ?? '';

/* ---------- 正式保存 ---------- */

interface PubSql {
  id: string;
  month: string;
  version: number;
  doc: MonthDoc;
  names: Names;
  changes: Change[];
  reason: string;
  line_text: string;
  published_at: Date;
  published_by: string;
}
const toPub = (r: PubSql): Publication => ({ id: Number(r.id), month: r.month, version: r.version, doc: r.doc, names: r.names, changes: r.changes, reason: r.reason, lineText: r.line_text, publishedAt: r.published_at.toISOString(), publishedBy: r.published_by });

export async function latestPublications(months: string[]): Promise<Publication[]> {
  return (await q<PubSql>('select distinct on (month) * from hana.publications where month = any($1) order by month, version desc', [months])).map(toPub);
}

export async function publicationHistory(month: string) {
  return (await q<Omit<PubSql, 'doc' | 'names'>>('select id, month, version, changes, reason, line_text, published_at, published_by from hana.publications where month = $1 order by version desc', [month])).map((r) => {
    const { doc: _d, names: _n, ...rest } = toPub(r as PubSql);
    return rest;
  });
}

export async function publish(months: string[], reason: string, by: string, origin: string) {
  await dailyBackup();
  const settings = await getSettings();
  const today = todayJst();
  return tx(async (c) => {
    const run = on(c);
    const names = buildNames(await getStaff(run), await getClients(run));
    const all: Change[] = [];
    let first = '';
    const saved: { month: string; id: string; version: number }[] = [];
    const revs: { n: number; date: string }[] = [];
    for (const month of [...months].sort()) {
      const [m] = await run<{ doc: MonthDoc }>('select doc from hana.months where month = $1 for update', [month]);
      if (!m) throw new HttpError(404, 'この月の表はまだありません');
      if (m.doc.prep) throw new HttpError(409, 'まだシフトの案を選んでいません');
      const [prev] = await run<PubSql>('select * from hana.publications where month = $1 order by version desc limit 1', [month]);
      const { doc, changes } = markPublished(prev?.doc ?? null, m.doc, today);
      if (prev && !changes.length && JSON.stringify(prev.doc) === JSON.stringify(doc)) continue;
      await run('update hana.months set doc = $2, rev = rev + 1, updated_at = now(), updated_by = $3 where month = $1', [month, doc, by]);
      const [row] = await run<{ id: string }>('insert into hana.publications (month, version, doc, names, changes, reason, published_by) values ($1, $2, $3, $4, $5::jsonb, $6, $7) returning id', [month, (prev?.version ?? 0) + 1, doc, names, JSON.stringify(changes), reason, by]);
      saved.push({ month, id: row.id, version: (prev?.version ?? 0) + 1 });
      if (!prev) first = month;
      all.push(...changes);
      for (const ch of changes) {
        const r = doc.weekRevs[mondayOf(ch.date)];
        if (r) revs.push(r);
      }
    }
    if (!saved.length) throw new HttpError(409, '前に保存したときから変わった所がありません');
    const stamp = `${saved.map((x) => `${saved.length > 1 ? `${Number(x.month.slice(5))}月 ` : ''}第${x.version}版`).join('・')}（${stampJst(new Date().toISOString())} 登録）`;
    const link = (path: string) => `${origin}/s/${settings.shareToken}${path}`;
    const firstDate = all.map((x) => x.date).sort()[0];
    const text = first ? firstPublishText(first, link(`/week?d=${daysIn(first)[0]}`), stamp) : lineText(all, names, reason, link(`/week?d=${firstDate ?? today}`), revs.length ? revs[revs.length - 1] : null, stamp);
    for (const s of saved) await run('update hana.publications set line_text = $2 where id = $1', [s.id, text]);
    await run('insert into hana.audit (by, action, detail) values ($1, $2, $3)', [by, '正式保存', saved.map((s) => s.month).join('・')]);
    return { months: saved.map((s) => s.month), lineText: text, changes: all };
  });
}

/** 前の版の内容を、作成中の表に戻す。従業員に見える表は、もう一度正式保存するまで変わらない */
export async function restoreVersion(month: string, version: number, by: string) {
  await dailyBackup('前の版に戻す前');
  const [p] = await q<{ doc: MonthDoc }>('select doc from hana.publications where month = $1 and version = $2', [month, version]);
  if (!p) throw new HttpError(404, 'その版が見つかりません');
  const [cur] = await q<{ doc: MonthDoc }>('select doc from hana.months where month = $1', [month]);
  await q('update hana.months set doc = $2, rev = rev + 1, updated_at = now(), updated_by = $3 where month = $1', [month, { ...p.doc, weekRevs: cur?.doc.weekRevs ?? p.doc.weekRevs }, by]);
  await audit(by, `第${version}版に戻す`, month);
}

/* ---------- 取り込み ---------- */

export async function importWeeks(weeks: ImportWeek[], by: string) {
  await dailyBackup('行程表を取り込む前');
  const months = weeks.flatMap((w) => [monthOf(w.monday), addMonths(monthOf(w.monday), 1)]).sort();
  if (!months.length) throw new HttpError(400, '取り込む週を選んでください');
  const result = await tx(async (c) => {
    const run = on(c);
    const staff = await getStaff(run);
    if (!staff.length) throw new HttpError(400, '先に職員の名簿を登録してください');
    const rows = await run<{ month: string; doc: MonthDoc }>('select month, doc from hana.months where month between $1 and $2 for update', [months[0], months[months.length - 1]]);
    const out = applyWeeks(weeks, staff, await getClients(run), Object.fromEntries(rows.map((r) => [r.month, r.doc])));
    for (const cl of out.newClients) await put(run, 'clients', cl.id, cl);
    for (const [m, doc] of Object.entries(out.docs)) {
      await run('insert into hana.months (month, doc, created_by, updated_by) values ($1, $2, $3, $3) on conflict (month) do update set doc = $2, rev = hana.months.rev + 1, updated_at = now(), updated_by = $3', [m, doc, by]);
    }
    return out;
  });
  await audit(by, '行程表Excelを取り込み', weeks.map((w) => w.monday).join('・'));
  return { visits: result.visits, newClients: result.newClients.map((c) => c.name), unknownStaff: result.unknownStaff, months: Object.keys(result.docs) };
}

/* ---------- 実績 ---------- */

const REC = "select staff_id, date, data, updated_at, updated_by from hana.records";
interface RecSql {
  staff_id: string;
  date: string;
  data: VisitRecord;
  updated_at: Date;
  updated_by: string;
}
const toRec = (r: RecSql): RecordRow => ({ staffId: r.staff_id, date: r.date, data: r.data, updatedAt: r.updated_at.toISOString(), updatedBy: r.updated_by });

export const getRecords = async (month: string) => (await q<RecSql>(`${REC} where date >= $1::date and date < ($1::date + interval '1 month') order by date`, [`${month}-01`])).map(toRec);
export const getRecordsBetween = async (from: string, to: string) => (await q<RecSql>(`${REC} where date between $1 and $2`, [from, to])).map(toRec);
export const getRecord = async (staffId: string, date: string) => (await q<RecSql>(`${REC} where staff_id = $1 and date = $2`, [staffId, date])).map(toRec)[0] ?? null;

/** 前回その車で記入した夜のメーター。翌朝の値の下書きに使う */
export async function lastMeter(staffId: string, date: string) {
  const [r] = await q<{ end: string; car: string }>("select data->>'meterEnd' as end, data->>'car' as car from hana.records where staff_id = $1 and date < $2 and data->>'meterEnd' <> '' order by date desc limit 1", [staffId, date]);
  return r ?? null;
}

const LIMIT: Record<string, number> = { carNote: 100, vehicleId: 40, meterStart: 12, meterEnd: 12, km: 12, route: 400, rideStart: 5, rideEnd: 5, toll: 12, diffNote: 400 };

export function cleanRecord(input: unknown): VisitRecord {
  const v = (input ?? {}) as Record<string, unknown>;
  const text = (k: string) => String(v[k] ?? '').normalize('NFKC').trim().slice(0, LIMIT[k]);
  const num = (k: string, label: string) => {
    const s = text(k).replace(/,/g, '');
    if (s && !/^\d+(\.\d+)?$/.test(s)) throw new HttpError(400, `${label}は数字で書いてください`);
    return s;
  };
  const car = ['company', 'private', 'none', 'other'].includes(String(v.car)) ? (v.car as VisitRecord['car']) : 'none';
  return {
    car, carNote: text('carNote'), vehicleId: text('vehicleId'), meterStart: num('meterStart', '朝のメーター'), meterEnd: num('meterEnd', '夜のメーター'), km: num('km', '距離'),
    route: String(v.route ?? '').trim().slice(0, LIMIT.route), rideStart: text('rideStart'), rideEnd: text('rideEnd'), toll: num('toll', '有料道路代'),
    diff: v.diff === 'changed' ? 'changed' : 'same', diffNote: String(v.diffNote ?? '').trim().slice(0, LIMIT.diffNote),
  };
}

export async function saveRecord(staffId: string, date: string, data: VisitRecord, by: string) {
  await tx(async (c) => {
    await c.query('insert into hana.records (staff_id, date, data, updated_by) values ($1, $2, $3, $4) on conflict (staff_id, date) do update set data = $3, updated_at = now(), updated_by = $4', [staffId, date, data, by]);
    await c.query('insert into hana.record_history (staff_id, date, data, by) values ($1, $2, $3, $4)', [staffId, date, data, by]);
  });
}

export const recordHistory = async (staffId: string, date: string) => (await q<RecSql & { at: Date; by: string }>('select staff_id, date, data, at as updated_at, by as updated_by from hana.record_history where staff_id = $1 and date = $2 order by id desc limit 20', [staffId, date])).map(toRec);

/* ---------- 控え ---------- */

const TABLES: Record<string, string> = {
  settings: 'key, value',
  staff: 'id, data',
  clients: 'id, data',
  vehicles: 'id, data',
  months: 'month, doc, rev, created_at, created_by',
  publications: 'month, version, doc, names, changes, reason, line_text, published_at, published_by',
  records: 'staff_id, date, data, updated_at, updated_by',
  ahead: 'id, day, data',
};

/** 管理者のパスワードと閲覧用アドレスは控えに入れない */
export async function dumpAll(): Promise<Buffer> {
  const out: Record<string, unknown> = { format: 'hanamizuki-plus', version: 1, at: new Date().toISOString() };
  for (const [t, cols] of Object.entries(TABLES)) out[t] = await q(`select ${cols} from hana.${t}`);
  for (const s of out.settings as { key: string; value: Partial<Settings> }[]) if (s.key === 'main') delete s.value.shareToken;
  return gzipSync(JSON.stringify(out));
}

/** その日の最初の書き込みの前に、自動で控えをとる。大きな操作の前にも note を付けてとる */
export async function dailyBackup(note = '') {
  const day = todayJst();
  if (!note && (await q("select 1 from hana.backups where day = $1 and note = ''", [day])).length) return;
  if (!(await q('select 1 from hana.staff limit 1')).length) return;
  await q('insert into hana.backups (day, note, data) values ($1, $2, $3)', [day, note, await dumpAll()]);
  await q("delete from hana.backups where id in (select id from (select id, row_number() over (partition by note = '' order by id desc) as n from hana.backups) x where n > 30)");
}

export const listBackups = async () => (await q<{ id: string; day: string; note: string; created_at: Date; size: number }>('select id, day, note, created_at, length(data) as size from hana.backups order by id desc')).map((b) => ({ id: Number(b.id), day: b.day, note: b.note, at: b.created_at.toISOString(), size: b.size }));
export const getBackup = async (id: number) => (await q<{ data: Buffer }>('select data from hana.backups where id = $1', [id]))[0]?.data ?? null;

export async function restoreAll(file: Buffer, by: string) {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse((file[0] === 0x1f ? gunzipSync(file, { maxOutputLength: 200_000_000 }) : file).toString('utf8'));
  } catch {
    throw new HttpError(400, 'このファイルは読めませんでした。控えのファイルを選んでください');
  }
  if (data.format !== 'hanamizuki-plus') throw new HttpError(400, 'このアプリの控えのファイルではないようです');
  const token = (await getSettings()).shareToken;
  await dailyBackup('控えから戻す前');
  await tx(async (c) => {
    for (const [t, cols] of Object.entries(TABLES)) {
      const rows = (data[t] ?? []) as Record<string, unknown>[];
      const names = cols.split(', ');
      await c.query(`delete from hana.${t}`);
      for (const r of rows) {
        const vals = names.map((n) => {
          const v = t === 'settings' && n === 'value' && r.key === 'main' ? { ...(r.value as object), shareToken: token } : r[n];
          return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
        });
        await c.query(`insert into hana.${t} (${cols}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`, vals);
      }
    }
    if (!((data.settings ?? []) as { key: string }[]).some((s) => s.key === 'main')) await c.query("insert into hana.settings (key, value) values ('main', $1)", [{ ...defaultSettings(), shareToken: token }]);
  });
  await audit(by, '控えから戻す', String(data.at ?? ''));
}

