import { describe, expect, it } from 'vitest';
import { addPlans, applyEdit, editPlanned, followers, lookAhead, reverseEdit, traceDocs, type Planned } from '@/lib/ahead';
import { emptyClient, emptyDoc, emptyStaff } from '@/lib/defaults';
import type { Ctx } from '@/lib/engine';
import { buildOp, proposeMonth } from '@/lib/month';
import { buildStaffView } from '@/lib/staffView';
import { applyOps } from '@/lib/engine';
import { daysIn, weekday } from '@/lib/time';
import type { Ahead, Client, MonthDoc, Staff } from '@/lib/types';

const staff = (id: string): Staff => ({ ...emptyStaff(id, Number(id.slice(1))), name: `職員${id}`, short: `職員${id}` });
const client = (id: string): Client => ({ ...emptyClient(id, 1), name: `利用者 ${id}` });
/** 2026年1月。c1 は毎週火曜の10時、c2 は毎週火曜の14時 */
const jan = (): MonthDoc => ({
  ...emptyDoc('2026-01'),
  visits: daysIn('2026-01').filter((d) => weekday(d) === 2).flatMap((date) => [
    { id: `a${date}`, date, start: 600, end: 660, kind: 'visit' as const, staffId: 's1', clientId: 'c1' },
    { id: `b${date}`, date, start: 840, end: 900, kind: 'visit' as const, staffId: 's2', clientId: 'c2' },
  ]),
});
const make = (ahead: Ahead[] = [], docs: Record<string, MonthDoc> = { '2026-01': jan() }): Ctx => ({ staff: [staff('s1'), staff('s2')], clients: [client('c1'), client('c2')], docs, holidays: {}, settings: { busyCount: 6 }, ahead });
const look = (c: Ctx, m: string, to = '2026-06') => lookAhead(c, traceDocs(c, to), m);
const of = (l: Planned[], id: string) => l.filter((p) => p.v.clientId === id);
const all = (c: Ctx) => ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].flatMap((m) => look(c, m));
const add = (c: Ctx, e: ReturnType<typeof editPlanned>): Ctx => ({ ...c, ahead: applyEdit(c.ahead!, e) });
const at = (l: Planned[], id: string, date: string) => l.find((p) => p.v.clientId === id && p.v.date === date)!;
/** 「先月と同じ担当」の案で、月の表を作る */
const build = (c: Ctx, m: string): Ctx => ({ ...c, docs: { ...c.docs, [m]: applyOps({ ...emptyDoc(m), prep: true }, [buildOp(proposeMonth(c, m)[0].doc)]) } });

describe('先の予定', () => {
  it('何か月先でも、今のシフトの写しが「未確認」で出る', () => {
    const c = make();
    for (const m of ['2026-02', '2026-06']) {
      const l = of(look(c, m), 'c1');
      expect(l.map((p) => p.v.date)).toEqual(daysIn(m).filter((d) => weekday(d) === 2));
      expect(l.every((p) => p.state === 'unchecked' && p.v.start === 600 && p.v.staffId === 's1')).toBe(true);
    }
  });

  it('この日だけの取りやめは、その日だけに効き、表を作ったあとの月にも残らない', () => {
    let c = make();
    c = add(c, editPlanned([at(look(c, '2026-02'), 'c1', '2026-02-10')], { cancel: true, state: 'fixed' }, true));
    expect(at(look(c, '2026-02'), 'c1', '2026-02-10').gone).toBe(true);
    expect(at(look(c, '2026-03'), 'c1', '2026-03-10').gone).toBeFalsy();
    c = build(c, '2026-02');
    expect(c.docs['2026-02'].visits.some((v) => v.clientId === 'c1' && v.date === '2026-02-10')).toBe(false);
    // 3月10日は、訪問がなかった2月10日から写す日
    expect(at(look(c, '2026-03'), 'c1', '2026-03-10')).toBeTruthy();
    expect(build(c, '2026-03').docs['2026-03'].visits.filter((v) => v.clientId === 'c1')).toHaveLength(5);
  });

  it('この日だけの時間の変更も、次の月へは写らない', () => {
    let c = make();
    c = add(c, editPlanned([at(look(c, '2026-02'), 'c1', '2026-02-10')], { start: 660, days: 1, to: { staffId: 's2' }, state: 'fixed' }, true));
    expect(look(c, '2026-02').find((p) => p.v.date === '2026-02-11')?.v).toMatchObject({ start: 660, end: 720, staffId: 's2' });
    c = build(c, '2026-02');
    expect(c.docs['2026-02'].visits.find((v) => v.date === '2026-02-11')).toMatchObject({ clientId: 'c1', start: 660, staffId: 's2' });
    expect(of(look(c, '2026-03'), 'c1').map((p) => [p.v.date, p.v.start, p.v.staffId])).toEqual(daysIn('2026-03').filter((d) => weekday(d) === 2).map((d) => [d, 600, 's1']));
  });

  it('これからずっとの変更は、表を作っても二重にならず続く', () => {
    let c = make();
    const l = all(c);
    const hit = followers(l, at(l, 'c1', '2026-02-10'));
    expect(hit).toHaveLength(21);
    c = add(c, editPlanned(hit, { start: 630, state: 'tentative' }, false));
    expect(at(look(c, '2026-02'), 'c1', '2026-02-03').v.start).toBe(600);
    expect(at(look(c, '2026-06'), 'c1', '2026-06-02').v.start).toBe(630);
    c = build(build(c, '2026-02'), '2026-03');
    const apr = of(look(c, '2026-04'), 'c1');
    expect(apr).toHaveLength(4);
    expect(apr.every((p) => p.v.start === 630 && p.state === 'tentative' && !p.lost)).toBe(true);
  });

  it('表を作るとき、確定はそのまま、仮予定と未確認は確かめる印が付く', () => {
    let c = make();
    const l = look(c, '2026-02');
    c = add(c, editPlanned([at(l, 'c1', '2026-02-10')], { cancel: true, state: 'tentative', memo: '返事待ち' }, true));
    c = add(c, editPlanned([at(l, 'c2', '2026-02-10')], { start: 870, state: 'tentative' }, true));
    c = add(c, editPlanned([at(l, 'c2', '2026-02-17')], { start: 870, state: 'fixed' }, true));
    const v = build(c, '2026-02').docs['2026-02'].visits;
    expect(v.find((x) => x.clientId === 'c1' && x.date === '2026-02-10')?.check).toBe('取りやめの仮予定が入っています（返事待ち）');
    expect(v.find((x) => x.clientId === 'c2' && x.date === '2026-02-10')).toMatchObject({ start: 870, check: '仮予定のままです' });
    expect(v.find((x) => x.clientId === 'c2' && x.date === '2026-02-17')).toMatchObject({ start: 870 });
    expect(v.find((x) => x.clientId === 'c2' && x.date === '2026-02-17')?.check).toBeUndefined();
  });

  it('毎週と隔週の追加。作ってある月は飛ばす', () => {
    const spot = { date: '2026-01-15', start: 600, end: 640, kind: 'visit' as const, staffId: null, clientId: 'c2' };
    const two = addPlans(spot, 2, '2026-03-31', '2026-06-30', 'tentative', '', (m) => m === '2026-01');
    expect(two.map((x) => x.set.date)).toEqual(['2026-02-12', '2026-02-26', '2026-03-12', '2026-03-26']);
    expect(two.every((x) => x.once)).toBe(true);
    let c = make(addPlans({ ...spot, date: '2026-02-05' }, 1, '', '2026-06-30', 'fixed', '', () => false));
    c = build(c, '2026-02');
    expect(look(c, '2026-03').filter((p) => weekday(p.v.date) === 4)).toHaveLength(4);
  });

  it('もとの予定がなくなった変更は残して知らせ、終わった方の予定は出さない', () => {
    let c = make();
    c = add(c, editPlanned([at(look(c, '2026-02'), 'c1', '2026-02-10')], { start: 700, state: 'fixed' }, true));
    const none = { ...c, docs: { '2026-01': { ...jan(), visits: jan().visits.filter((v) => v.clientId !== 'c1') } } };
    expect(of(look(none, '2026-02'), 'c1').map((p) => [p.v.date, p.lost])).toEqual([['2026-02-10', true]]);
    const ended = { ...c, clients: [{ ...client('c1'), endDate: '2026-01-31' }, client('c2')] };
    expect(of(look(ended, '2026-02'), 'c1')).toEqual([]);
  });

  it('同じ日の別の時間の予定を、まちがえて取りやめない', () => {
    let c = make();
    c = add(c, editPlanned([at(look(c, '2026-02'), 'c2', '2026-02-10')], { cancel: true, state: 'fixed' }, true));
    const moved = { ...c, docs: { '2026-01': { ...jan(), visits: jan().visits.map((v) => (v.clientId === 'c2' ? { ...v, start: 570, end: 600 } : v)) } } };
    expect(at(look(moved, '2026-02'), 'c2', '2026-02-10').gone).toBeFalsy();
  });

  it('元に戻す、いつもどおりに戻す', () => {
    const c = make();
    const e = editPlanned(of(look(c, '2026-02'), 'c1'), { state: 'fixed' }, true);
    const next = applyEdit([], e);
    expect(next).toHaveLength(4);
    expect(applyEdit(next, reverseEdit([], e))).toEqual([]);
    const back = editPlanned(of(look({ ...c, ahead: next }, '2026-02'), 'c1'), { state: 'unchecked' }, true);
    expect(back).toMatchObject({ put: [], del: next.map((x) => x.id) });
  });

  it('従業員の画面には、先の予定も自宅も送らない', () => {
    const c = build(make(), '2026-02');
    const v = buildStaffView([], {}, { shareToken: '', stationName: '', stationAddress: '', stationLat: null, stationLng: null, busyCount: 6, yenPerKm: 20 }, {}, '2026-02-01');
    expect(Object.keys(v).sort()).toEqual(['docs', 'holidays', 'names', 'places', 'station', 'today', 'updates']);
    expect(c.docs['2026-02'].visits.length).toBe(8);
  });
});
