import { emptyDoc } from './defaults';
import { newId } from './names';
import { addDays, addMonths, daysIn, hm, mdw, mondayOf, monthOf, parseHm, weekDates, weekday } from './time';
import type { Ahead, Change, Client, Compat, License, MonthDoc, Names, Op, RosterCell, Settings, Staff, Visit } from './types';

export const DAY_START = 540;
export const DAY_END = 1050;
export const LUNCH: [number, number] = [720, 780];

export interface Ctx {
  staff: Staff[];
  clients: Client[];
  docs: Record<string, MonthDoc>;
  holidays: Record<string, string>;
  settings: Pick<Settings, 'busyCount'>;
  /** 先の予定。月の表を作るときに入れる */
  ahead?: Ahead[];
}

export const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/* ---------- 在籍と勤務 ---------- */

export function isActive(p: Pick<Staff | Client, 'startDate' | 'endDate' | 'leaves'>, date: string) {
  if (p.startDate && date < p.startDate) return false;
  if (p.endDate && date > p.endDate) return false;
  return !p.leaves.some((l) => l.from && date >= l.from && (!l.to || date <= l.to));
}

/** 勤務の印が、その時間を休みにするか */
export function markCovers(mark: string | undefined, start: number, end: number) {
  if (mark === '－' || mark === '有') return true;
  if (mark === '△') return start < LUNCH[0];
  if (mark === '▽') return end > LUNCH[1];
  return false;
}

export const cellOf = (docs: Record<string, MonthDoc>, staffId: string, date: string): RosterCell | undefined =>
  docs[monthOf(date)]?.roster[staffId]?.[date];

export function offReason(ctx: Ctx, staffId: string, v: Pick<Visit, 'date' | 'start' | 'end'>, ignore: Set<string> = new Set()): string | null {
  const s = ctx.staff.find((x) => x.id === staffId);
  if (!s) return '名簿にいません';
  if (!isActive(s, v.date)) return '在籍していない日です';
  const cell = cellOf(ctx.docs, staffId, v.date);
  if (cell) {
    if (markCovers(cell.plan, v.start, v.end)) return 'お休みの日です';
  } else if (!s.workdays.includes(weekday(v.date))) return '勤務の曜日ではありません';
  const from = parseHm(s.workFrom);
  const to = parseHm(s.workTo);
  if ((from !== null && v.start < from) || (to !== null && v.end > to + 5)) return '勤務時間の外です';
  const doc = ctx.docs[monthOf(v.date)];
  if (doc?.visits.some((o) => o.kind === 'off' && o.staffId === staffId && o.date === v.date && !ignore.has(o.id) && overlap(o, v))) return '時間外の印がある時間です';
  return null;
}

/* ---------- 操作 ---------- */

const RELEASE = (v: Visit) => v.kind !== 'off' && v.kind !== 'free';

/** 編集の操作を月のデータに当てる。画面とサーバーで同じものを使う */
export function applyOps(src: MonthDoc, ops: Op[]): MonthDoc {
  const doc: MonthDoc = { ...src, visits: [...src.visits], roster: { ...src.roster }, compat: { ...src.compat }, conference: [...src.conference] };
  for (const op of ops) {
    if (op.t === 'put') {
      if (monthOf(op.visit.date) !== doc.month) continue;
      const i = doc.visits.findIndex((v) => v.id === op.visit.id);
      const v = { ...op.visit };
      if (v.staffId) v.fromStaffId = null;
      if (i >= 0) doc.visits[i] = v;
      else doc.visits.push(v);
    } else if (op.t === 'del') {
      doc.visits = doc.visits.filter((v) => v.id !== op.id);
    } else if (op.t === 'roster') {
      if (monthOf(op.date) !== doc.month) continue;
      const row = { ...(doc.roster[op.staffId] ?? {}) };
      if (op.cell) row[op.date] = op.cell;
      else delete row[op.date];
      doc.roster[op.staffId] = row;
      // 休みにすると訪問は「担当がまだ」に変わり、出勤に戻すと元の担当に戻る
      const mark = op.cell ? op.cell.plan : '－';
      doc.visits = doc.visits.map((v) => {
        if (v.date !== op.date || !RELEASE(v)) return v;
        const off = markCovers(mark, v.start, v.end);
        if (v.staffId === op.staffId && off) return { ...v, staffId: null, fromStaffId: op.staffId };
        if (!v.staffId && v.fromStaffId === op.staffId && !off) return { ...v, staffId: op.staffId, fromStaffId: null };
        return v;
      });
    } else if (op.t === 'compat') {
      if (op.value) doc.compat[op.clientId] = op.value;
      else delete doc.compat[op.clientId];
    } else if (op.t === 'conference') {
      doc.conference = doc.conference.filter((d) => d !== op.date);
      if (op.on) doc.conference.push(op.date);
    } else if (op.t === 'memo') doc.memo = op.memo;
    else if (op.t === 'checked') doc.checked = { ...doc.checked, [op.kind]: op.value ?? undefined };
    else if (op.t === 'hold') {
      const list = { ...doc.hold?.[op.kind] };
      if (op.value) list[op.id] = op.value;
      else delete list[op.id];
      doc.hold = { ...doc.hold, [op.kind]: list };
    } else if (op.t === 'build') {
      doc.visits = op.visits.filter((v) => monthOf(v.date) === doc.month);
      doc.roster = op.roster;
      doc.conference = [...op.conference];
      if (op.prep) doc.prep = true;
      else delete doc.prep;
    }
  }
  return doc;
}

/** before を after に変える操作の並び。取り消し（元に戻す）に使う */
export function diffOps(from: MonthDoc, after: MonthDoc): Op[] {
  const ops: Op[] = [];
  let before = from;
  if (!before.prep !== !after.prep) {
    ops.push({ t: 'build', visits: after.visits, roster: after.roster, conference: after.conference, prep: after.prep });
    before = applyOps(before, ops);
  }
  for (const sid of new Set([...Object.keys(before.roster), ...Object.keys(after.roster)])) {
    const a = before.roster[sid] ?? {};
    const b = after.roster[sid] ?? {};
    if (a === b) continue;
    for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[d]) !== JSON.stringify(b[d])) ops.push({ t: 'roster', staffId: sid, date: d, cell: b[d] ?? null });
    }
  }
  const old = new Map(before.visits.map((v) => [v.id, v]));
  const next = new Map(after.visits.map((v) => [v.id, v]));
  for (const v of before.visits) if (!next.has(v.id)) ops.push({ t: 'del', id: v.id });
  const rosterTouched = ops.some((o) => o.t === 'roster');
  for (const v of after.visits) {
    const o = old.get(v.id);
    if (!o || (o !== v && JSON.stringify(o) !== JSON.stringify(v)) || rosterTouched) ops.push({ t: 'put', visit: v });
  }
  for (const c of new Set([...Object.keys(before.compat), ...Object.keys(after.compat)])) {
    if (before.compat[c] !== after.compat[c]) ops.push({ t: 'compat', clientId: c, value: after.compat[c] ?? null });
  }
  for (const d of before.conference) if (!after.conference.includes(d)) ops.push({ t: 'conference', date: d, on: false });
  for (const d of after.conference) if (!before.conference.includes(d)) ops.push({ t: 'conference', date: d, on: true });
  if (before.memo !== after.memo) ops.push({ t: 'memo', memo: after.memo });
  for (const kind of ['staff', 'clients'] as const) if (before.checked?.[kind] !== after.checked?.[kind]) ops.push({ t: 'checked', kind, value: after.checked?.[kind] ?? null });
  for (const kind of ['staff', 'clients', 'compat'] as const) {
    const a = before.hold?.[kind] ?? {};
    const b = after.hold?.[kind] ?? {};
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[id] !== b[id]) ops.push({ t: 'hold', kind, id, value: b[id] ?? null });
  }
  return ops;
}

/* ---------- 相性と資格 ---------- */

export type CompatState = 'ok' | 'ng' | 'blank' | 'unconfirmed';

export function compatOf(doc: MonthDoc | undefined, clientId: string | null | undefined, staffId: string): CompatState {
  if (!clientId) return 'ok';
  const c = doc?.compat[clientId];
  if (!c) return 'unconfirmed';
  return c.ok[staffId] ?? 'blank';
}

/** 直近に確認された相性。見つからなければ null */
export function lastCompat(docs: Record<string, MonthDoc>, clientId: string, before: string): { month: string; value: Compat } | null {
  for (const m of Object.keys(docs).filter((x) => x < before).sort().reverse()) {
    const value = docs[m].compat[clientId];
    if (value) return { month: m, value };
  }
  return null;
}

/** その訪問に入れる職種。名簿の条件を優先し、なければこれまでに訪問した人の職種から判断する */
export function licensesFor(ctx: Ctx, clientId: string, date: string): Set<License> | null {
  const c = ctx.clients.find((x) => x.id === clientId);
  if (!c) return null;
  const rules = c.rules.filter((r) => r.weekday === weekday(date));
  if (rules.length) {
    if (rules.some((r) => r.license === 'any')) return null;
    return new Set(rules.map((r) => r.license as License));
  }
  const seen = new Set<License>();
  const lic = new Map(ctx.staff.map((s) => [s.id, s.license]));
  for (const d of Object.values(ctx.docs)) for (const v of d.visits) if (v.clientId === clientId && v.staffId && lic.has(v.staffId)) seen.add(lic.get(v.staffId)!);
  return seen.size ? seen : null;
}

/* ---------- 集計 ---------- */

export const visitsOn = (ctx: Pick<Ctx, 'docs'>, date: string) => ctx.docs[monthOf(date)]?.visits.filter((v) => v.date === date) ?? [];

export function dayCount(ctx: Pick<Ctx, 'docs'>, staffId: string, date: string, ignore?: Set<string>) {
  return visitsOn(ctx, date).filter((v) => v.kind === 'visit' && v.staffId === staffId && !ignore?.has(v.id)).length;
}

/** 直近4週間に、その職員がその利用者様を訪問した回数 */
export function recentCount(ctx: Pick<Ctx, 'docs'>, staffId: string, clientId: string, date: string) {
  const from = addDays(date, -28);
  let n = 0;
  for (const d of Object.values(ctx.docs)) for (const v of d.visits) if (v.staffId === staffId && v.clientId === clientId && v.date >= from && v.date < date) n++;
  return n;
}

/* ---------- 代わりの候補 ---------- */

export interface Candidate {
  staff: Staff;
  ok: boolean;
  reasons: string[];
  count: number;
  recent: number;
  compat: CompatState;
  score: number;
}

export function candidates(ctx: Ctx, v: Visit, ignore: Set<string> = new Set()): Candidate[] {
  const lic = v.clientId ? licensesFor(ctx, v.clientId, v.date) : null;
  const doc = ctx.docs[monthOf(v.date)];
  const skip = new Set([...ignore, v.id]);
  const day = visitsOn(ctx, v.date);
  return ctx.staff
    .filter((s) => isActive(s, v.date))
    .map((s) => {
      const reasons: string[] = [];
      const off = offReason(ctx, s.id, v, skip);
      if (off) reasons.push(off);
      const hit = day.find((o) => o.staffId === s.id && !skip.has(o.id) && o.kind !== 'off' && overlap(o, v));
      if (hit) reasons.push(`${hm(hit.start)}に別の予定があります`);
      if (v.clientId && (lic ? !lic.has(s.license) : s.license === 'other')) reasons.push('職種が合いません');
      const compat = compatOf(doc, v.clientId, s.id);
      if (compat === 'ng') reasons.push('相性が × です');
      const count = dayCount(ctx, s.id, v.date, skip);
      const recent = v.clientId ? recentCount(ctx, s.id, v.clientId, v.date) : 0;
      const score = count * 10 + recent * 4 + (compat === 'blank' ? 5 : 0);
      return { staff: s, ok: !reasons.length, reasons, count, recent, compat, score };
    })
    .sort((a, b) => Number(b.ok) - Number(a.ok) || a.reasons.length - b.reasons.length || a.score - b.score || a.staff.sort - b.staff.sort);
}

/** 「担当がまだ」の訪問に、候補の上から順に仮で割り当てる */
export function autoFill(ctx: Ctx, month: string): { ops: Op[]; filled: number; left: number } {
  let work: Ctx = { ...ctx, docs: { ...ctx.docs } };
  const ops: Op[] = [];
  const open = work.docs[month].visits.filter((v) => !v.staffId && v.kind === 'visit').sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  let left = 0;
  for (const v of open) {
    const best = candidates(work, v).find((c) => c.ok);
    if (!best) {
      left++;
      continue;
    }
    const op: Op = { t: 'put', visit: { ...v, staffId: best.staff.id, fromStaffId: null } };
    ops.push(op);
    work = { ...work, docs: { ...work.docs, [month]: applyOps(work.docs[month], [op]) } };
  }
  return { ops, filled: ops.length, left };
}

/* ---------- 月の作成 ---------- */

export function defaultCell(s: Staff, date: string): RosterCell {
  const wd = weekday(date);
  return { plan: wd >= 1 && wd <= 5 && s.workdays.includes(wd) ? '○' : '－' };
}

export const RARE = new Set(['monthly', 'bimonthly']);

/** 4週間前の同じ曜日から写す。写し元が同じ月に入るときは、さらに4週間さかのぼる */
export function sourceDate(date: string) {
  let d = addDays(date, -28);
  while (monthOf(d) >= monthOf(date)) d = addDays(d, -28);
  return d;
}

export function createMonth(ctx: Ctx, month: string): MonthDoc {
  const doc = emptyDoc(month);
  const days = daysIn(month);
  for (const s of ctx.staff) {
    const row: Record<string, RosterCell> = {};
    for (const d of days) if (isActive(s, d)) row[d] = defaultCell(s, d);
    if (Object.keys(row).length) doc.roster[s.id] = row;
  }
  const staff = new Map(ctx.staff.map((s) => [s.id, s]));
  const clients = new Map(ctx.clients.map((c) => [c.id, c]));
  const covered = new Set<string>();
  for (const date of days) {
    const src = sourceDate(date);
    const from = ctx.docs[monthOf(src)];
    if (!from) continue;
    if (from.conference.includes(src)) doc.conference.push(date);
    for (const v of from.visits.filter((x) => x.date === src)) {
      if (['off', 'free', 'meeting', 'training', 'sales'].includes(v.kind)) continue;
      const c = v.clientId ? clients.get(v.clientId) : undefined;
      if (v.kind === 'visit' && (!c || !isActive(c, date))) continue;
      const nv: Visit = { id: newId('v'), date, start: v.start, end: v.end, kind: v.kind, staffId: v.staffId, clientId: v.clientId ?? null, star: v.star };
      if (v.title) nv.title = v.title;
      if (v.color) nv.color = v.color;
      // 引き継ぎなど一時的な付き添い（水色）は、もう1人の行があるので写さない
      if (v.support) continue;
      if (!nv.staffId && v.fromStaffId) nv.staffId = v.fromStaffId;
      const rare = c?.rules.some((r) => r.weekday === weekday(date) && RARE.has(r.frequency));
      if (ctx.holidays[date]) nv.check = `祝日（${ctx.holidays[date]}）です`;
      else if (rare) nv.check = '毎週ではない訪問です';
      const s = nv.staffId ? staff.get(nv.staffId) : undefined;
      if (nv.staffId && (!s || !isActive(s, date))) {
        if (v.kind !== 'visit') continue;
        nv.staffId = null;
      } else if (s && doc.roster[s.id]?.[date]?.plan === '－') {
        // 土曜や決まった曜日の外の出勤は、先月に入っていた人をそのまま出勤にする
        doc.roster[s.id][date] = { plan: '○' };
      }
      if (c) covered.add(`${c.id}/${weekday(date)}`);
      doc.visits.push(nv);
    }
  }
  // 先月に訪問がなかった利用者様は、名簿の訪問条件から仮の予定を作る
  const sourceMonths = new Set([addMonths(month, -1), addMonths(month, -2)]);
  const known = new Set<string>();
  for (const m of sourceMonths) for (const v of ctx.docs[m]?.visits ?? []) if (v.clientId) known.add(v.clientId);
  for (const c of ctx.clients) {
    if (known.has(c.id)) continue;
    doc.visits.push(...ruleVisits(c, month, covered));
  }
  return doc;
}

/** 名簿の訪問条件から、その月の仮の予定を作る */
export function ruleVisits(c: Client, month: string, covered = new Set<string>()): Visit[] {
  const out: Visit[] = [];
  const days = daysIn(month);
  for (const r of c.rules) {
    const start = parseHm(r.start);
    if (start === null || covered.has(`${c.id}/${r.weekday}`)) continue;
    const dates = days.filter((d) => weekday(d) === r.weekday && isActive(c, d));
    const use = r.frequency === 'weekly' ? dates : r.frequency === 'biweekly' ? dates.filter((_, i) => i % 2 === 0) : dates.slice(0, 1);
    for (const date of use) {
      for (let i = 0; i < Math.max(1, r.people); i++) {
        out.push({ id: newId('v'), date, start, end: start + (r.minutes || 30), kind: 'visit', staffId: null, clientId: c.id, star: i > 0, check: '名簿の条件から新しく作りました' });
      }
    }
  }
  return out;
}

/** 名簿の在籍やお休み期間の変更を、これからの日付の表に反映する */
export function syncStaff(doc: MonthDoc, s: Staff, from: string): MonthDoc {
  let out = doc;
  for (const date of daysIn(doc.month)) {
    if (date < from) continue;
    const has = out.roster[s.id]?.[date];
    const active = isActive(s, date);
    if (active && !has) out = applyOps(out, [{ t: 'roster', staffId: s.id, date, cell: defaultCell(s, date) }]);
    if (!active && (has || out.visits.some((v) => v.date === date && v.staffId === s.id))) out = applyOps(out, [{ t: 'roster', staffId: s.id, date, cell: null }]);
  }
  return out;
}

/** 利用者様の終了・お休み期間に入った訪問を外す */
export function syncClient(doc: MonthDoc, c: Client, from: string): MonthDoc {
  const visits = doc.visits.filter((v) => v.clientId !== c.id || v.date < from || isActive(c, v.date));
  return visits.length === doc.visits.length ? doc : { ...doc, visits };
}

/* ---------- 警告 ---------- */

export interface Warning {
  level: 'red' | 'yellow' | 'info';
  type: 'overlap' | 'off' | 'open' | 'ng' | 'unconfirmed' | 'license' | 'busy' | 'same' | 'backup' | 'check';
  date?: string;
  visitIds: string[];
  staffId?: string;
  clientId?: string;
  text: string;
}

export function warningsFor(ctx: Ctx, month: string, range?: { from: string; to: string }): Warning[] {
  const doc = ctx.docs[month];
  if (!doc) return [];
  const out: Warning[] = [];
  const sname = (id: string) => ctx.staff.find((s) => s.id === id)?.short ?? '';
  const cname = (id?: string | null) => ctx.clients.find((c) => c.id === id)?.name ?? '';
  const licCache = new Map<string, Set<License> | null>();
  const visits = doc.visits.filter((v) => !range || (v.date >= range.from && v.date <= range.to)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const byRow = new Map<string, Visit[]>();
  const unconfirmed = new Set<string>();
  for (const v of visits) {
    const label = v.kind === 'visit' ? `${cname(v.clientId)}様` : v.title || '予定';
    if (!v.staffId) {
      if (v.kind !== 'free' && v.kind !== 'off') out.push({ level: 'red', type: 'open', date: v.date, visitIds: [v.id], clientId: v.clientId ?? undefined, text: `${mdw(v.date)} ${hm(v.start)} ${label}の担当がまだです` });
      continue;
    }
    const key = `${v.date}/${v.staffId}`;
    byRow.set(key, [...(byRow.get(key) ?? []), v]);
    if (v.kind === 'off' || v.kind === 'free') continue;
    const off = offReason(ctx, v.staffId, v);
    if (off) out.push({ level: 'red', type: 'off', date: v.date, visitIds: [v.id], staffId: v.staffId, text: `${mdw(v.date)} ${hm(v.start)} ${label}：${sname(v.staffId)}さんは${off}` });
    if (v.kind !== 'visit' || !v.clientId) continue;
    const comp = compatOf(doc, v.clientId, v.staffId);
    if (comp === 'ng') out.push({ level: 'yellow', type: 'ng', date: v.date, visitIds: [v.id], staffId: v.staffId, text: `${mdw(v.date)} ${hm(v.start)} ${label}と${sname(v.staffId)}さんの相性が × です` });
    if (comp === 'unconfirmed') unconfirmed.add(v.clientId);
    const lk = `${v.clientId}/${weekday(v.date)}`;
    if (!licCache.has(lk)) licCache.set(lk, licensesFor(ctx, v.clientId, v.date));
    const lic = licCache.get(lk);
    const st = ctx.staff.find((s) => s.id === v.staffId);
    if (lic && st && !v.star && !v.support && !lic.has(st.license)) out.push({ level: 'yellow', type: 'license', date: v.date, visitIds: [v.id], staffId: v.staffId, text: `${mdw(v.date)} ${hm(v.start)} ${label}：${st.short}さんの職種が名簿の条件と違います` });
    if (v.check) out.push({ level: 'info', type: 'check', date: v.date, visitIds: [v.id], text: `${mdw(v.date)} ${hm(v.start)} ${label}：${v.check}` });
  }
  for (const [key, list] of byRow) {
    const [date, staffId] = key.split('/');
    const real = list.filter((v) => v.kind !== 'off' && v.kind !== 'free');
    for (let i = 0; i < real.length; i++) {
      for (let j = i + 1; j < real.length; j++) {
        if (overlap(real[i], real[j])) out.push({ level: 'red', type: 'overlap', date, staffId, visitIds: [real[i].id, real[j].id], text: `${mdw(date)} ${sname(staffId)}さんの予定が ${hm(real[j].start)} ごろに重なっています` });
      }
    }
    const n = list.filter((v) => v.kind === 'visit').length;
    if (n >= ctx.settings.busyCount) out.push({ level: 'yellow', type: 'busy', date, staffId, visitIds: [], text: `${mdw(date)} ${sname(staffId)}さんは${n}件です。ほかの人にも頼めそうです` });
  }
  if (unconfirmed.size) out.push({ level: 'yellow', type: 'unconfirmed', visitIds: [], text: `相性の確認がまだの利用者様が${unconfirmed.size}名います` });
  if (!range) {
    const per = new Map<string, Map<string, number>>();
    for (const v of visits) {
      if (v.kind !== 'visit' || !v.clientId || !v.staffId || v.star) continue;
      const m = per.get(v.clientId) ?? new Map();
      m.set(v.staffId, (m.get(v.staffId) ?? 0) + 1);
      per.set(v.clientId, m);
    }
    for (const [cid, m] of per) {
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      if (m.size === 1 && total >= 4) out.push({ level: 'info', type: 'same', visitIds: [], clientId: cid, staffId: [...m.keys()][0], text: `${cname(cid)}様は${total}回とも${sname([...m.keys()][0])}さんです。交代できる人がいると安心です` });
    }
    for (const [cid, c] of Object.entries(doc.compat)) {
      const oks = Object.values(c.ok).filter((x) => x === 'ok').length;
      if (oks === 1) out.push({ level: 'info', type: 'backup', visitIds: [], clientId: cid, text: `${cname(cid)}様は ○ の人が1人だけです。交代要員がいません` });
    }
  }
  const rank = { red: 0, yellow: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || (a.date ?? '').localeCompare(b.date ?? ''));
}

/* ---------- 変更点 ---------- */

const pick = (v: Visit) => ({ date: v.date, start: v.start, end: v.end, staffId: v.staffId, clientId: v.clientId ?? null, title: v.title });

export function diffDocs(before: MonthDoc, after: MonthDoc): Change[] {
  const out: Change[] = [];
  const old = new Map(before.visits.map((v) => [v.id, v]));
  const next = new Set(after.visits.map((v) => v.id));
  for (const v of after.visits) {
    if (v.kind === 'off') continue;
    const o = old.get(v.id);
    if (!o) {
      out.push({ type: 'add', date: v.date, visitId: v.id, before: null, after: pick(v) });
      continue;
    }
    const base = { date: v.date, visitId: v.id, before: pick(o), after: pick(v) };
    if (o.date !== v.date) out.push({ type: 'date', ...base });
    else if (o.start !== v.start || o.end !== v.end) out.push({ type: 'time', ...base });
    else if (o.staffId !== v.staffId) out.push({ type: 'staff', ...base });
    else if ((o.clientId ?? null) !== (v.clientId ?? null) || (o.title ?? '') !== (v.title ?? '') || o.kind !== v.kind) out.push({ type: 'other', ...base });
  }
  for (const v of before.visits) if (!next.has(v.id) && v.kind !== 'off') out.push({ type: 'cancel', date: v.date, visitId: v.id, before: pick(v), after: null });
  for (const sid of new Set([...Object.keys(before.roster), ...Object.keys(after.roster)])) {
    const a = before.roster[sid] ?? {};
    const b = after.roster[sid] ?? {};
    for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if ((a[d]?.plan ?? '') !== (b[d]?.plan ?? '')) out.push({ type: 'roster', date: d, staffId: sid, text: `${a[d]?.plan || 'なし'} → ${b[d]?.plan || 'なし'}` });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || (x.after?.start ?? x.before?.start ?? 0) - (y.after?.start ?? y.before?.start ?? 0));
}

export function changedWeeks(changes: Change[]): string[] {
  const s = new Set<string>();
  for (const c of changes) {
    s.add(mondayOf(c.date));
    if (c.before) s.add(mondayOf(c.before.date));
  }
  return [...s].sort();
}

/** 正式保存の前に、変わった訪問へ赤字の印を付け、週ごとの更新回数を進める */
export function markPublished(before: MonthDoc | null, after: MonthDoc, today: string): { doc: MonthDoc; changes: Change[] } {
  if (!before) {
    const weekRevs = { ...after.weekRevs };
    for (const d of daysIn(after.month)) {
      const m = mondayOf(d);
      weekRevs[m] ??= { n: 1, date: today };
    }
    return { doc: { ...after, weekRevs }, changes: [] };
  }
  const changes = diffDocs(before, after);
  const ids = new Set(changes.filter((c) => c.visitId && c.type !== 'cancel').map((c) => c.visitId));
  const weekRevs = { ...after.weekRevs };
  for (const m of changedWeeks(changes)) weekRevs[m] = { n: (weekRevs[m]?.n ?? 1) + 1, date: today };
  return { doc: { ...after, weekRevs, visits: after.visits.map((v) => (ids.has(v.id) && !v.red ? { ...v, red: true } : v)) }, changes };
}

export function buildNames(staff: Staff[], clients: Client[]): Names {
  return {
    staff: Object.fromEntries(staff.map((s) => [s.id, { short: s.short || s.name, name: s.name, license: s.license, job: s.job, color: s.color, sort: s.sort, tint: s.tint, workdays: s.workdays, workTo: s.workTo, inRoster: s.inRoster !== false, rosterSort: s.rosterSort || 0 }])),
    clients: Object.fromEntries(clients.map((c) => [c.id, { name: c.name, color: c.color }])),
  };
}

/* ---------- 変更案 ---------- */

export type Trouble =
  | { type: 'staff'; staffId: string; date: string; part: 'all' | 'am' | 'pm'; mark: '有' | '－' }
  | { type: 'client'; visitIds: string[] };

export interface PlanMove {
  before: Visit;
  after: Visit;
  ok: boolean;
  note: string;
}

export interface Plan {
  key: 'A' | 'B' | 'C';
  title: string;
  lead: string;
  moves: PlanMove[];
  unresolved: number;
  touched: string[];
  maxCount: number;
  ops: Op[];
}

export function affectedVisits(ctx: Ctx, t: Trouble): Visit[] {
  if (t.type === 'client') {
    const ids = new Set(t.visitIds);
    return Object.values(ctx.docs).flatMap((d) => d.visits.filter((v) => ids.has(v.id)));
  }
  const mark = t.part === 'am' ? '△' : t.part === 'pm' ? '▽' : '－';
  return visitsOn(ctx, t.date).filter((v) => v.staffId === t.staffId && RELEASE(v) && markCovers(mark, v.start, v.end));
}

export function troubleOps(ctx: Ctx, t: Trouble): Op[] {
  if (t.type !== 'staff') return [];
  const plan = t.part === 'am' ? '△' : t.part === 'pm' ? '▽' : t.mark;
  return [{ t: 'roster', staffId: t.staffId, date: t.date, cell: { ...(cellOf(ctx.docs, t.staffId, t.date) ?? {}), plan } }];
}

function withOps(ctx: Ctx, ops: Op[]): Ctx {
  const docs = { ...ctx.docs };
  for (const m of Object.keys(docs)) {
    const mine = ops.filter((o) => opMonth(docs, o) === m);
    if (mine.length) docs[m] = applyOps(docs[m], mine);
  }
  return { ...ctx, docs };
}

export function opMonth(docs: Record<string, MonthDoc>, o: Op): string | null {
  if (o.t === 'put') return monthOf(o.visit.date);
  if (o.t === 'del') return Object.keys(docs).find((m) => docs[m].visits.some((v) => v.id === o.id)) ?? null;
  if (o.t === 'roster' || o.t === 'conference') return monthOf(o.date);
  return null;
}

/** 月をまたいで日付を動かすときは、元の月から消して新しい月に置く */
export function moveOps(before: Visit, after: Visit): Op[] {
  return monthOf(before.date) === monthOf(after.date) ? [{ t: 'put', visit: after }] : [{ t: 'del', id: before.id }, { t: 'put', visit: after }];
}

const partnersOf = (ctx: Ctx, v: Visit) => (v.clientId ? visitsOn(ctx, v.date).filter((o) => o.id !== v.id && o.clientId === v.clientId && o.start === v.start && o.staffId) : []);

/**
 * 変更案を3つ作る。A 代わりの人が入る / B 同じ日に時間をずらす / C 同じ週の別の日にずらす。
 * round を増やすと、候補の次の順位を使って別の案になる。
 */
export function proposePlans(ctx: Ctx, t: Trouble, round: number, today: string): Plan[] {
  const base = affectedVisits(ctx, t).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const pre = troubleOps(ctx, t);
  const defs: { key: Plan['key']; title: string; lead: string }[] = [
    { key: 'A', title: '代わりの人が入る', lead: '日にちと時間はそのままです' },
    { key: 'B', title: '時間をずらす', lead: '同じ日の、空いている時間に移します' },
    { key: 'C', title: '日をずらす', lead: '同じ週の、別の日に移します' },
  ];
  return defs.map((def) => {
    let work = withOps(ctx, pre);
    const ops: Op[] = [...pre];
    const moves: PlanMove[] = [];
    for (const v of base) {
      const options = optionsFor(work, v, def.key, t, today);
      const choice = options.length ? options[round % options.length] : null;
      const after: Visit = choice ? { ...v, ...choice.set } : { ...v, staffId: null, fromStaffId: v.staffId ?? v.fromStaffId ?? null };
      const mine = moveOps(v, after);
      for (const p of choice?.partners ?? []) mine.push(...moveOps(p, { ...p, date: after.date, start: after.start, end: after.end }));
      ops.push(...mine);
      work = withOps(work, mine);
      moves.push({ before: v, after, ok: !!choice, note: choice?.note ?? (def.key === 'A' ? '代われる人が見つかりません' : '入れる所が見つかりません') });
      for (const p of choice?.partners ?? []) moves.push({ before: p, after: { ...p, date: after.date, start: after.start, end: after.end }, ok: true, note: 'いっしょに訪問する人も移ります' });
    }
    const touched = [...new Set(moves.flatMap((m) => [m.after.staffId, m.before.staffId]).filter((x): x is string => !!x))];
    const maxCount = Math.max(0, ...moves.filter((m) => m.after.staffId).map((m) => dayCount(work, m.after.staffId!, m.after.date)));
    return { ...def, moves, ops, touched, maxCount, unresolved: moves.filter((m) => !m.ok).length };
  });
}

interface Option {
  set: Partial<Visit>;
  partners: Visit[];
  note: string;
  score: number;
}

function optionsFor(ctx: Ctx, v: Visit, key: Plan['key'], t: Trouble, today: string): Option[] {
  const out: Option[] = [];
  const origin = v.staffId;
  const push = (slot: { date: string; start: number }, penalty: number) => {
    const moved: Visit = { ...v, date: slot.date, start: slot.start, end: slot.start + (v.end - v.start) };
    const shifted = moved.date !== v.date || moved.start !== v.start;
    const partners = shifted ? partnersOf(ctx, v) : [];
    const ignore = new Set(partners.map((p) => p.id));
    if (shifted && v.clientId && visitsOn(ctx, moved.date).some((o) => o.clientId === v.clientId && o.id !== v.id && !ignore.has(o.id))) return;
    for (const p of partners) {
      const at = { ...p, date: moved.date, start: moved.start, end: moved.end };
      if (offReason(ctx, p.staffId!, at, ignore) || visitsOn(ctx, at.date).some((o) => o.staffId === p.staffId && o.id !== p.id && o.kind !== 'off' && overlap(o, at))) return;
    }
    // 先に置いた付き添いの人は候補から外す
    const taken = new Set((shifted ? partners : partnersOf(ctx, v)).map((p) => p.staffId));
    const pool = candidates(ctx, moved, ignore).filter((c) => c.ok && !taken.has(c.staff.id));
    const best = shifted ? pool.slice(0, 2) : pool;
    const same = pool.find((c) => c.staff.id === origin);
    if (same && !best.includes(same)) best.unshift(same);
    for (const c of best) {
      const keep = c.staff.id === origin;
      out.push({
        set: { date: moved.date, start: moved.start, end: moved.end, staffId: c.staff.id, fromStaffId: null },
        partners,
        note: `${c.staff.short}さん（この日${c.count + 1}件目${keep ? '・担当はそのまま' : c.recent ? `・この4週で${c.recent}回` : '・しばらく担当していません'}）${c.compat === 'unconfirmed' ? '　相性は未確認です' : ''}`,
        score: c.score + penalty - (keep ? 25 : 0),
      });
    }
  };
  if (key === 'A') {
    push({ date: v.date, start: v.start }, 0);
    if (t.type === 'client') return out.filter((o) => o.set.staffId !== origin).sort((a, b) => a.score - b.score);
  } else if (key === 'B') {
    for (let s = DAY_START; s + (v.end - v.start) <= DAY_END; s += 30) {
      const e = s + (v.end - v.start);
      if (s === v.start || (s < LUNCH[1] && e > LUNCH[0])) continue;
      push({ date: v.date, start: s }, Math.abs(s - v.start) / 15);
    }
  } else {
    for (const d of weekDates(mondayOf(v.date))) {
      if (d === v.date || d < today || weekday(d) === 6 || !ctx.docs[monthOf(d)] || ctx.holidays[d]) continue;
      for (const s of [v.start, v.start - 60, v.start + 60]) {
        const e = s + (v.end - v.start);
        if (s < DAY_START || e > DAY_END || (s < LUNCH[1] && e > LUNCH[0])) continue;
        push({ date: d, start: s }, s === v.start ? 0 : 12);
      }
    }
  }
  out.sort((a, b) => a.score - b.score);
  // 「やり直し」で時間も日も変わるように、同じ枠が続かない順に並べる
  if (key === 'A') return out;
  const seen = new Set<string>();
  const first: Option[] = [];
  const rest: Option[] = [];
  for (const o of out) {
    const k = `${o.set.date}/${o.set.start}`;
    (seen.has(k) ? rest : first).push(o);
    seen.add(k);
  }
  return [...first, ...rest];
}
