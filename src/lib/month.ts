import { buildVisits, isPlanned, traceDocs } from './ahead';
import { applyOps, autoFill, candidates, compatOf, createMonth, dayCount, isActive, markCovers, type Ctx } from './engine';
import { addMonths, daysIn, hm, md, mdw } from './time';
import type { Change, Client, MonthDoc, Names, Op, Staff, Visit } from './types';

/* ---------- ①② 先月と今月の顔ぶれ ---------- */

export type PersonState = 'new' | 'gone' | 'ends' | 'leave' | 'back' | 'same';

/** 先月とくらべて、この月にどう変わるか。どちらの月にもいない人は null */
export function personState(p: Staff | Client, month: string): { state: PersonState; text: string } | null {
  const days = daysIn(month);
  const last = daysIn(addMonths(month, -1));
  const end = days[days.length - 1];
  const inTerm = (d: string) => (!p.startDate || d >= p.startDate) && (!p.endDate || d <= p.endDate);
  const now = days.some(inTerm);
  const before = last.some(inTerm);
  if (!now && !before) return null;
  if (!now) return { state: 'gone', text: `${md(p.endDate)}まで` };
  if (!before) return { state: 'new', text: p.startDate ? `${md(p.startDate)}から` : '新しい方' };
  if (p.endDate && p.endDate <= end) return { state: 'ends', text: `${md(p.endDate)}まで` };
  const l = p.leaves.find((x) => x.from && x.from <= end && (!x.to || x.to >= days[0]));
  if (l) return { state: 'leave', text: `${md(l.from)}〜${l.to ? md(l.to) : ''}　${l.note}`.trim() };
  if (last.some((d) => inTerm(d) && !isActive(p, d))) return { state: 'back', text: 'お休みから戻る方' };
  return { state: 'same', text: '' };
}

export const activeIn = (p: Staff | Client, month: string) => daysIn(month).some((d) => isActive(p, d));

/** この月に訪問する（予定を作る前なら、訪問しそうな）利用者様 */
export function monthClients(ctx: Ctx, month: string): Client[] {
  const doc = ctx.docs[month];
  if (!doc) return [];
  if (!doc.prep) {
    const ids = new Set(doc.visits.map((v) => v.clientId));
    return ctx.clients.filter((c) => ids.has(c.id));
  }
  const seen = new Set([-1, -2].flatMap((n) => ctx.docs[addMonths(month, n)]?.visits.map((v) => v.clientId) ?? []));
  return ctx.clients.filter((c) => activeIn(c, month) && (seen.has(c.id) || c.rules.length > 0));
}

/* ---------- ④ 忙しさ ---------- */

/** 0 訪問なし / 1 ゆとり / 2 ふつう / 3 多め / 4 多すぎるかも（設定の件数以上） */
export type Load = 0 | 1 | 2 | 3 | 4;

export function loadLevel(count: number, busy: number): Load {
  if (!count) return 0;
  if (count >= busy) return 4;
  if (count >= busy - 1) return 3;
  return count * 2 >= busy - 1 ? 2 : 1;
}

export interface LoadRow { id: string; name: string; color: string; counts: Record<string, number>; off: Set<string>; total: number }

export function loadRows(doc: MonthDoc, names: Names, dates: string[]): LoadRow[] {
  const want = new Set(dates);
  const rows = new Map<string, LoadRow>();
  const row = (id: string) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { id, name: names.staff[id]?.short ?? '', color: names.staff[id]?.color ?? '#475569', counts: {}, off: new Set(), total: 0 }));
    return r;
  };
  for (const [id, cells] of Object.entries(doc.roster)) {
    if (!names.staff[id]) continue;
    // 印のない日は、在籍していないかお休みの期間
    if (dates.some((d) => cells[d])) for (const d of dates) if (!cells[d] || ['－', '有'].includes(cells[d].plan)) row(id).off.add(d);
  }
  for (const v of doc.visits) {
    if (v.kind !== 'visit' || !v.staffId || !want.has(v.date)) continue;
    const r = row(v.staffId);
    r.counts[v.date] = (r.counts[v.date] ?? 0) + 1;
    r.total++;
  }
  return [...rows.values()].sort((a, b) => (names.staff[a.id]?.sort ?? 0) - (names.staff[b.id]?.sort ?? 0));
}

/* ---------- ④ シフトの案 ---------- */

export interface MonthPlan {
  key: 'same' | 'even' | 'share';
  title: string;
  lead: string;
  doc: MonthDoc;
  open: number;
  /** 先月のままの担当から替えた件数 */
  moved: number;
  /** 件数が多すぎる日（人と日の組） */
  busyDays: number;
  max: number;
  /** 1人だけが続けて担当している利用者様 */
  single: number;
}

const visitCount = (doc: MonthDoc) => {
  const by = new Map<string, Visit[]>();
  for (const v of doc.visits) if (v.kind === 'visit' && v.clientId && v.staffId && !v.star && !v.support) by.set(v.clientId, [...(by.get(v.clientId) ?? []), v]);
  return by;
};

/** 1人で訪問する、入れ替えてもよい訪問か */
const movable = (doc: MonthDoc, v: Visit) => v.kind === 'visit' && !!v.staffId && !v.star && !v.support && !isPlanned(v) && !doc.visits.some((o) => o.id !== v.id && o.date === v.date && o.start === v.start && o.clientId === v.clientId);

function baseDoc(ctx: Ctx, month: string): MonthDoc {
  const now = ctx.docs[month];
  // 前の月がまだなら写しで補い、その日だけの変更は次の月へ持ちこまない
  const made = createMonth({ ...ctx, docs: traceDocs(ctx, addMonths(month, -1)) }, month);
  // 先に入れた休みの希望を優先し、休みと重なる訪問や相性が × の担当は外す
  const roster = now ? now.roster : made.roster;
  const visits = buildVisits(ctx, month, made.visits).map((v) => {
    const hold = v.clientId ? now?.hold?.clients?.[v.clientId] : undefined;
    const out: Visit = hold ? { ...v, check: `保留中の利用者様です${hold.memo ? `（${hold.memo}）` : ''}` } : v;
    if (!out.staffId || out.kind === 'off' || out.kind === 'free') return out;
    const off = markCovers(roster[out.staffId]?.[out.date]?.plan, out.start, out.end);
    const ng = compatOf(now, out.clientId, out.staffId) === 'ng';
    return off || ng ? { ...out, staffId: null, fromStaffId: off ? out.staffId : null } : out;
  });
  const { prep: _, ...keep } = now ?? made;
  return { ...keep, visits, roster, conference: made.conference };
}

const withDoc = (ctx: Ctx, doc: MonthDoc): Ctx => ({ ...ctx, docs: { ...ctx.docs, [doc.month]: doc } });
const give = (doc: MonthDoc, v: Visit, staffId: string): MonthDoc => ({ ...doc, visits: doc.visits.map((x) => (x.id === v.id ? { ...x, staffId, fromStaffId: null } : x)) });

/** 件数の多い人から少ない人へ、相性が ○ のときだけ移す */
function evenOut(ctx: Ctx, start: MonthDoc): MonthDoc {
  let doc = start;
  for (const date of daysIn(doc.month)) {
    for (let i = 0; i < 12; i++) {
      const work = withDoc(ctx, doc);
      const count = new Map<string, number>();
      for (const v of doc.visits) if (v.date === date && v.kind === 'visit' && v.staffId) count.set(v.staffId, (count.get(v.staffId) ?? 0) + 1);
      let best: { v: Visit; to: string; gap: number; score: number } | null = null;
      for (const [id, n] of count) {
        if (n < 3) continue;
        for (const v of doc.visits) {
          if (v.date !== date || v.staffId !== id || !movable(doc, v)) continue;
          for (const c of candidates(work, v)) {
            if (!c.ok || c.compat !== 'ok' || c.staff.id === id || n - c.count < 2) continue;
            const gap = n - c.count;
            if (!best || gap > best.gap || (gap === best.gap && c.recent > best.score)) best = { v, to: c.staff.id, gap, score: c.recent };
          }
        }
      }
      if (!best) break;
      doc = give(doc, best.v, best.to);
    }
  }
  return doc;
}

/** ずっと同じ人が行っている利用者様に、月に1回だけ別の ○ の人を入れる */
function shareOut(ctx: Ctx, start: MonthDoc): MonthDoc {
  let doc = start;
  for (const list of visitCount(start).values()) {
    if (list.length < 4 || new Set(list.map((v) => v.staffId)).size > 1) continue;
    const work = withDoc(ctx, doc);
    let best: { v: Visit; to: string; score: number } | null = null;
    for (const v of list) {
      if (!movable(doc, v)) continue;
      for (const c of candidates(work, v)) {
        if (!c.ok || c.compat !== 'ok' || c.staff.id === v.staffId || c.count + 1 >= ctx.settings.busyCount) continue;
        const score = c.count - dayCount(work, v.staffId!, v.date);
        if (!best || score < best.score) best = { v, to: c.staff.id, score };
      }
    }
    if (best) doc = give(doc, best.v, best.to);
  }
  return doc;
}

export function measure(doc: MonthDoc, busy: number) {
  const per = new Map<string, number>();
  for (const v of doc.visits) if (v.kind === 'visit' && v.staffId) per.set(`${v.date}/${v.staffId}`, (per.get(`${v.date}/${v.staffId}`) ?? 0) + 1);
  return {
    open: doc.visits.filter((v) => !v.staffId && v.kind !== 'off' && v.kind !== 'free').length,
    busyDays: [...per.values()].filter((n) => n >= busy).length,
    max: Math.max(0, ...per.values()),
    single: [...visitCount(doc).values()].filter((l) => l.length >= 4 && new Set(l.map((v) => v.staffId)).size === 1).length,
  };
}

/** 月のシフトの案を3つ作る。どれを使うかは人が選ぶ */
export function proposeMonth(ctx: Ctx, month: string): MonthPlan[] {
  const raw = baseDoc(ctx, month);
  const filled = applyOps(raw, autoFill(withDoc(ctx, raw), month).ops);
  const docs: [MonthPlan['key'], string, string, MonthDoc][] = [
    ['same', '先月と同じ担当', '担当をできるだけ変えません。お休みの人の分だけ、代わりの人を入れます。', filled],
    ['even', '忙しさをならす', '件数の多い人から、相性が ○ の余裕のある人へ移します。', evenOut(ctx, filled)],
    ['share', '交代できる人を増やす', 'いつも同じ人が行くお宅に、月に1回だけ、相性が ○ の別の人を入れます。', shareOut(ctx, filled)],
  ];
  const first = new Map(filled.visits.map((v) => [v.id, v.staffId]));
  return docs.map(([key, title, lead, doc]) => ({ key, title, lead, doc, moved: doc.visits.filter((v) => first.get(v.id) !== v.staffId).length, ...measure(doc, ctx.settings.busyCount) }));
}

export const buildOp = (doc: MonthDoc): Op => ({ t: 'build', visits: doc.visits, roster: doc.roster, conference: doc.conference });

/** 名簿の条件はあるのに、この月の予定が1つもない利用者様 */
export function clientsWithoutVisits(ctx: Ctx, month: string): Client[] {
  const doc = ctx.docs[month];
  if (!doc || doc.prep) return [];
  const have = new Set(doc.visits.map((v) => v.clientId));
  return ctx.clients.filter((c) => c.rules.length > 0 && activeIn(c, month) && !have.has(c.id));
}

/* ---------- ⑤ 変わったところ ---------- */

export interface ChangeLine { key: string; kind: string; date: string; who: string; before: string; after: string }

const KIND: Record<Change['type'], string> = { add: '追加', cancel: '中止', staff: '担当', time: '時間', date: '日にち', other: '内容', roster: '勤務' };

/** 変更点を「前」と「後」の言葉にする（管理者の画面用。利用者様の名前が入る） */
export function changeLines(changes: Change[], names: Names): ChangeLine[] {
  const staff = (id?: string | null) => (id ? (names.staff[id]?.short ?? '') : '担当がまだ');
  return changes.map((c, i) => {
    const v = c.after ?? c.before;
    if (c.type === 'roster') {
      const [a, b] = (c.text ?? '').split(' → ');
      return { key: `${i}`, kind: KIND.roster, date: c.date, who: `${staff(c.staffId)}さん`, before: a, after: b };
    }
    const when = (x: NonNullable<Change['after']>) => `${c.before && c.after && c.before.date !== c.after.date ? `${mdw(x.date)} ` : ''}${hm(x.start)}${c.type === 'time' ? `〜${hm(x.end)}` : ''} ${staff(x.staffId)}`;
    return {
      key: `${i}`, kind: KIND[c.type], date: c.date,
      who: v?.clientId ? `${names.clients[v.clientId]?.name ?? ''}様` : v?.title || '予定',
      before: c.before ? when(c.before) : '', after: c.after ? when(c.after) : '',
    };
  });
}

