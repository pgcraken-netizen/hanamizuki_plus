import { createMonth, isActive, markCovers, type Ctx } from './engine';
import { newId } from './names';
import { addDays, addMonths, daysIn, hm, mdw, monthOf, weekday } from './time';
import type { Ahead, AheadSpot, AheadState, MonthDoc, Names, Visit } from './types';

/** 何か月先まで予定を入れられるか */
export const AHEAD_MONTHS = 12;
export const STATE_WORD: Record<AheadState, string> = { unchecked: '未確認', tentative: '仮予定', fixed: '確定' };

const PLAN = 'plan';
/** 先の予定から入った訪問か。人が決めたものなので、案づくりで担当を動かさない */
export const isPlanned = (v: Pick<Visit, 'id'>) => v.id.startsWith(`${PLAN}`);
export const isBuilt = (doc?: MonthDoc): doc is MonthDoc => !!doc && !doc.prep;

/** 先の予定の1件。いつもの予定に、変更があれば重ねたもの */
export interface Planned {
  v: Visit;
  state: AheadState;
  base?: Visit;
  item?: Ahead;
  gone?: boolean;
  /** もとの予定が見つからなくなった変更 */
  lost?: boolean;
}

const KEYS = ['date', 'start', 'end', 'kind', 'staffId', 'clientId', 'title', 'star', 'support', 'note'] as const;
export const spotOf = (v: AheadSpot): AheadSpot => Object.fromEntries(KEYS.map((k) => [k, v[k]]).filter(([k, x]) => x !== undefined || k === 'staffId')) as unknown as AheadSpot;
const goal = (i: Ahead): AheadSpot => ({ ...i.was, ...i.set }) as AheadSpot;
const same = (a: AheadSpot, b: AheadSpot) => a.date === b.date && a.kind === b.kind && (a.clientId ?? '') === (b.clientId ?? '') && (a.clientId ? true : (a.title ?? '') === (b.title ?? ''));

/* ---------- いつもの予定（写し） ---------- */

/** その日だけの変更を、なかったことにした表。次の月を写すもとに使う */
function unplan(docs: Record<string, MonthDoc>, items: Ahead[]): Record<string, MonthDoc> {
  const out = { ...docs };
  const put = (v: AheadSpot) => {
    const doc = out[monthOf(v.date)];
    if (isBuilt(doc) && !doc.visits.some((o) => same(o, v) && o.start === v.start && !!o.star === !!v.star)) out[doc.month] = { ...doc, visits: [...doc.visits, { ...v, id: newId('v') }] };
  };
  for (const i of items) {
    if (!i.once) continue;
    if (i.cancel) {
      if (i.was && i.state === 'fixed') put(i.was);
      continue;
    }
    const doc = out[monthOf(goal(i).date)];
    if (!isBuilt(doc) || !doc.visits.some((v) => v.id === i.id)) continue;
    out[doc.month] = { ...doc, visits: doc.visits.filter((v) => v.id !== i.id) };
    if (i.was) put(i.was);
  }
  return out;
}

/** to の月まで、まだ作っていない月を、今のシフトの写しで埋める */
export function traceDocs(ctx: Ctx, to: string): Record<string, MonthDoc> {
  const docs = unplan(Object.fromEntries(Object.entries(ctx.docs).filter(([, d]) => isBuilt(d))), ctx.ahead ?? []);
  const first = Object.keys(docs).sort()[0];
  if (!first) return docs;
  for (let m = first; m <= to; m = addMonths(m, 1)) {
    if (docs[m]) continue;
    const made = createMonth({ ...ctx, docs }, m);
    const seen = new Map<string, number>();
    docs[m] = {
      ...made,
      // 作り直しても同じ予定に同じ印が付くようにする
      visits: made.visits.map((v) => {
        const k = `t${v.date}/${v.clientId || v.title || v.kind}/${v.start}`;
        const n = seen.get(k) ?? 0;
        seen.set(k, n + 1);
        return { ...v, id: n ? `${k}/${n}` : k };
      }),
    };
  }
  return docs;
}

/* ---------- 重ねる ---------- */

/** いつもの予定に、先の予定を重ねる */
export function overlay(ctx: Pick<Ctx, 'staff' | 'clients'>, month: string, base: Visit[], items: Ahead[]): Planned[] {
  const free = new Set(base);
  const hit = new Map<string, Visit>();
  const inMonth = (s: AheadSpot | null) => !!s && monthOf(s.date) === month;
  const mine = items.filter((i) => inMonth(i.was) || (!i.cancel && inMonth(goal(i))));
  const claim = (i: Ahead, s: AheadSpot, ok: (v: Visit) => boolean) => {
    if (hit.has(i.id)) return;
    const v = [...free].filter((o) => same(o, s) && ok(o)).sort((a, b) => Math.abs(a.start - s.start) - Math.abs(b.start - s.start) || Number(b.staffId === s.staffId) - Number(a.staffId === s.staffId))[0];
    if (!v) return;
    free.delete(v);
    hit.set(i.id, v);
  };
  for (const i of mine) if (i.was) claim(i, i.was, (v) => v.start === i.was!.start && !!v.star === !!i.was!.star && v.staffId === i.was!.staffId);
  // もとの予定が少し動いていても、同じ方の同じ日の近い時間なら、その予定への変更とみなす
  for (const i of mine) if (i.was) claim(i, i.was, (v) => Math.abs(v.start - i.was!.start) <= 90 && !!v.star === !!i.was!.star);
  // 「これからずっと」の変更が、もう写しのほうに入っているとき
  for (const i of mine) if (!i.once && !i.cancel) claim(i, goal(i), (v) => v.start === goal(i).start && !!v.star === !!goal(i).star);

  const out: Planned[] = [...free].map((v) => ({ v, base: v, state: 'unchecked' }));
  for (const i of mine) {
    const b = hit.get(i.id);
    if (i.cancel) {
      if (b) out.push({ v: { ...b, id: i.id }, base: b, item: i, state: i.state, gone: true });
      continue;
    }
    const lost = !b && inMonth(i.was);
    if (lost && !Object.keys(i.set).length) continue;
    const v: Visit = { ...(b ?? i.was), ...i.set, id: i.id } as Visit;
    if (monthOf(v.date) !== month) continue;
    if (v.clientId) {
      const c = ctx.clients.find((x) => x.id === v.clientId);
      if (!c || !isActive(c, v.date)) continue;
    }
    if (v.staffId) {
      const s = ctx.staff.find((x) => x.id === v.staffId);
      if (!s || !isActive(s, v.date)) v.staffId = null;
    }
    out.push({ v, base: b, item: i, state: i.state, ...(lost ? { lost } : {}) });
  }
  return out.sort((a, b) => a.v.date.localeCompare(b.v.date) || a.v.start - b.v.start);
}

/** 先の月の見通し。traced は traceDocs の結果 */
export function lookAhead(ctx: Ctx, traced: Record<string, MonthDoc>, month: string): Planned[] {
  const doc = traced[month];
  if (!doc) return [];
  const roster = ctx.docs[month]?.roster;
  return overlay(ctx, month, doc.visits, ctx.ahead ?? []).map((p) => {
    // 先に入れたお休みの希望と重なる訪問は「担当がまだ」にする
    if (!p.v.staffId || !markCovers(roster?.[p.v.staffId]?.[p.v.date]?.plan, p.v.start, p.v.end)) return p;
    return { ...p, v: { ...p.v, staffId: null, fromStaffId: p.v.staffId } };
  });
}

/** 月の表を作るときの訪問。確定はそのまま、仮予定と未確認は「確かめる」印を付けて入れる */
export function buildVisits(ctx: Ctx, month: string, base: Visit[]): Visit[] {
  if (!ctx.ahead?.length) return base;
  return overlay(ctx, month, base, ctx.ahead).flatMap(({ v, item, gone, lost }) => {
    if (!item) return [v];
    if (gone && item.state === 'fixed') return [];
    const { check: _, ...rest } = v;
    if (item.state === 'fixed' && !lost) return [rest];
    const memo = item.memo ? `（${item.memo}）` : '';
    // 取りやめが決まっていない訪問は、消さずに残して人に確かめてもらう。印は残さず、普通の訪問として扱う
    if (gone) return [{ ...rest, id: newId('v'), check: `取りやめの${STATE_WORD[item.state]}が入っています${memo}` }];
    return [{ ...rest, check: lost ? `先の予定で変えましたが、もとの予定が見つかりません${memo}` : `${STATE_WORD[item.state]}のままです${memo}` }];
  });
}

/* ---------- 変える ---------- */

export interface Patch {
  /** 日にちを何日動かすか */
  days?: number;
  start?: number;
  /** 始まりを何分ずらすか */
  shift?: number;
  length?: number;
  to?: Partial<Pick<AheadSpot, 'staffId' | 'clientId' | 'kind' | 'title' | 'star' | 'support' | 'note'>>;
  state?: AheadState;
  memo?: string;
  /** true は取りやめ、false は取りやめをやめる */
  cancel?: boolean;
}

/** 1件を変えたあとの記録。いつもどおりで未確認なら記録は要らないので null */
export function changed(p: Planned, patch: Patch, once: boolean, by = ''): Ahead | null {
  const was = p.item ? p.item.was : p.base ? spotOf(p.base) : null;
  const now = spotOf(p.v.staffId || !p.v.fromStaffId ? p.v : { ...p.v, staffId: p.v.fromStaffId });
  const start = (patch.start ?? now.start) + (patch.shift ?? 0);
  const next: AheadSpot = { ...now, ...patch.to, date: addDays(now.date, patch.days ?? 0), start, end: start + (patch.length ?? now.end - now.start) };
  const set = was ? (Object.fromEntries(KEYS.filter((k) => (next[k] || null) !== (was[k] || null)).map((k) => [k, next[k] ?? (k === 'staffId' || k === 'clientId' ? null : k === 'star' || k === 'support' ? false : '')])) as Partial<AheadSpot>) : spotOf(next);
  const cancel = patch.cancel ?? !!p.gone;
  const item: Ahead = { id: p.item?.id ?? newId(PLAN), was, set: cancel && was ? {} : set, state: patch.state ?? p.state, memo: patch.memo ?? p.item?.memo ?? '', once: p.item ? p.item.once && once : once, at: '', by };
  if (cancel) item.cancel = true;
  if (cancel && !was) return null;
  return was && !cancel && !Object.keys(set).length && item.state === 'unchecked' && !item.memo ? null : item;
}

export interface Edit { put: Ahead[]; del: string[] }

export function editPlanned(list: Planned[], patch: Patch, once: boolean): Edit {
  const out: Edit = { put: [], del: [] };
  for (const p of list) {
    const item = changed(p, patch, once);
    if (item) out.put.push(item);
    else if (p.item) out.del.push(p.item.id);
  }
  return out;
}

export const applyEdit = (items: Ahead[], e: Edit): Ahead[] => {
  const drop = new Set([...e.del, ...e.put.map((x) => x.id)]);
  return [...items.filter((x) => !drop.has(x.id)), ...e.put];
};

/** e を取り消す操作 */
export const reverseEdit = (items: Ahead[], e: Edit): Edit => {
  const old = new Map(items.map((x) => [x.id, x]));
  return {
    put: [...e.del, ...e.put.map((x) => x.id)].map((id) => old.get(id)).filter((x): x is Ahead => !!x),
    del: e.put.filter((x) => !old.has(x.id)).map((x) => x.id),
  };
};

/** この予定と、これから先の同じ曜日・同じ時間の同じ予定 */
export function followers(list: Planned[], p: Planned, until = '9999'): Planned[] {
  const wd = weekday(p.v.date);
  return list.filter((q) => q === p || (q.v.date > p.v.date && q.v.date <= until && weekday(q.v.date) === wd && same({ ...q.v, date: '' }, { ...p.v, date: '' }) && q.v.start === p.v.start && !!q.v.star === !!p.v.star && !!q.gone === !!p.gone));
}

/** 新しい予定を、1回だけ、または毎週・隔週で足す。skip は、もう作ってある月 */
export function addPlans(spot: AheadSpot, every: 0 | 1 | 2, until: string, last: string, state: AheadState, memo: string, skip: (month: string) => boolean): Ahead[] {
  const out: Ahead[] = [];
  const end = until && until < last ? until : last;
  for (let d = spot.date; d <= end; d = addDays(d, 7 * every)) {
    if (!skip(monthOf(d))) out.push({ id: newId(PLAN), was: null, set: { ...spotOf(spot), date: d }, state, memo, once: !every || !!until, at: '', by: '' });
    if (!every) break;
  }
  return out;
}

export const lastDay = (today: string) => daysIn(addMonths(monthOf(today), AHEAD_MONTHS)).pop()!;

/** 変更の中身を、短い言葉にする。いつもどおりなら空 */
export function aheadText(p: Planned, names: Names): string {
  const i = p.item;
  if (p.gone) return '取りやめ';
  if (!i) return '';
  if (!i.was) return '追加';
  const who = (id?: string | null) => (id ? (names.staff[id]?.short ?? '') : '未定');
  const s = i.set;
  return [
    s.date !== undefined && `${mdw(i.was.date)}から移動`,
    s.start !== undefined && `${hm(i.was.start)}→${hm(s.start)}`,
    s.start === undefined && s.end !== undefined && `長さ ${s.end - i.was.start}分`,
    s.staffId !== undefined && `${who(i.was.staffId)}→${who(s.staffId)}`,
    (['clientId', 'kind', 'title', 'star', 'support', 'note'] as const).some((k) => s[k] !== undefined) && '内容を変更',
  ].filter(Boolean).join('・');
}
