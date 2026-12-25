import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { emptyClient, emptyDoc, emptyRecord, emptyStaff, defaultSettings } from '@/lib/defaults';
import { applyOps, buildNames, candidates, compatOf, createMonth, diffDocs, diffOps, markPublished, proposePlans, syncStaff, warningsFor, type Ctx } from '@/lib/engine';
import { buildOp, changeLines, loadLevel, personState, proposeMonth } from '@/lib/month';
import { parseKouteihyo, readKouteihyo } from '@/lib/importer';
import { applyWeeks } from '@/lib/importApply';
import { lineText } from '@/lib/line';
import { kinmuSheet, kouteiSheet, rosterTotals } from '@/lib/sheet';
import { buildStaffView } from '@/lib/staffView';
import { formDays, kmOf, sumKm, yenFor } from '@/lib/trips';
import type { Client, MonthDoc, Publication, RecordRow, Staff, Visit } from '@/lib/types';
import { kojinXlsx, shayouXlsx } from '@/server/excel/forms';
import { sheetXlsx } from '@/server/excel/sheet';

// 名前はすべて架空
const staff = (id: string, short: string, p: Partial<Staff> = {}): Staff => ({ ...emptyStaff(id, Number(id.slice(1))), name: `${short}　花`, short, homeAddress: '秘密の自宅', homeLat: 36.1, homeLng: 139.1, ...p });
const client = (id: string, name: string, p: Partial<Client> = {}): Client => ({ ...emptyClient(id, Number(id.slice(1))), name, note: '管理者だけのメモ', ...p });
const visit = (id: string, date: string, start: number, staffId: string | null, clientId: string, p: Partial<Visit> = {}): Visit => ({ id, date, start, end: start + 60, kind: 'visit', staffId, clientId, ...p });
const S = [staff('s1', '桃井'), staff('s2', '藤咲'), staff('s3', '白石'), staff('s4', '桜庭', { license: 'OT' })];
const C = [client('c1', '春野　空'), client('c2', '月岡　海')];

function month(m: string, visits: Visit[]): MonthDoc {
  const base = createMonth({ staff: S, clients: C, docs: {}, holidays: {}, settings: { busyCount: 6 } }, m);
  return { ...base, visits };
}
// 2026年12月14日は月曜日
const dec = () => month('2026-12', [visit('v1', '2026-12-14', 540, 's1', 'c1'), visit('v2', '2026-12-14', 630, 's1', 'c2'), visit('v3', '2026-12-15', 540, 's2', 'c1')]);
const ctx = (docs: Record<string, MonthDoc>, p: Partial<Ctx> = {}): Ctx => ({ staff: S, clients: C, docs, holidays: {}, settings: { busyCount: 6 }, ...p });

describe('月の作成', () => {
  it('4週間前の同じ曜日から写し、相性は引き継がない', () => {
    const d = { ...dec(), compat: { c1: { ok: { s1: 'ok' as const }, memo: '', at: '', by: '' } } };
    const jan = createMonth(ctx({ '2026-12': d }), '2027-01');
    expect(jan.visits.filter((v) => v.date === '2027-01-11').map((v) => [v.start, v.staffId, v.clientId])).toEqual([[540, 's1', 'c1'], [630, 's1', 'c2']]);
    expect(jan.compat).toEqual({});
    expect(compatOf(jan, 'c1', 's1')).toBe('unconfirmed');
  });
  it('辞めた人の訪問は「担当がまだ」に、終わった利用者様は写さず、祝日には印を付ける', () => {
    const c = ctx({ '2026-12': dec() }, { staff: [{ ...S[0], endDate: '2026-12-31' }, ...S.slice(1)], clients: [C[0], { ...C[1], endDate: '2026-12-31' }], holidays: { '2027-01-11': '成人の日' } });
    const v = createMonth(c, '2027-01').visits.filter((x) => x.date === '2027-01-11');
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ staffId: null, clientId: 'c1' });
    expect(v[0].check).toContain('成人の日');
  });
});

describe('勤務表と行程表のつながり', () => {
  it('休みにすると訪問が外れて青い帯になり、戻すと担当も戻る', () => {
    const off = applyOps(dec(), [{ t: 'roster', staffId: 's1', date: '2026-12-14', cell: { plan: '－' } }]);
    expect(off.visits.slice(0, 2).every((v) => v.staffId === null && v.fromStaffId === 's1')).toBe(true);
    const sheet = kouteiSheet({ '2026-12': off }, buildNames(S, C), '2026-12-14');
    const row = sheet.rowInfo.find((r) => r.staffId === 's1' && r.date === '2026-12-14')!.row;
    expect(sheet.cells.filter((x) => x.r === row && x.fill === '#00B0F0').length).toBeGreaterThan(5);
    const on = applyOps(off, [{ t: 'roster', staffId: 's1', date: '2026-12-14', cell: { plan: '○' } }]);
    expect(on.visits[0].staffId).toBe('s1');
  });
  it('午前休みは午前の訪問だけを外す', () => {
    const d = { ...dec(), visits: [visit('a', '2026-12-14', 540, 's1', 'c1'), visit('b', '2026-12-14', 840, 's1', 'c2')] };
    expect(applyOps(d, [{ t: 'roster', staffId: 's1', date: '2026-12-14', cell: { plan: '△' } }]).visits.map((v) => v.staffId)).toEqual([null, 's1']);
  });
  it('元に戻す操作で、もとの表に戻る', () => {
    const a = dec();
    const b = applyOps(a, [{ t: 'roster', staffId: 's1', date: '2026-12-14', cell: { plan: '有' } }, { t: 'del', id: 'v3' }]);
    const c = applyOps(b, diffOps(b, a));
    expect(diffDocs(a, c)).toEqual([]);
  });
  it('退職日を入れると、その日からあとだけが変わる', () => {
    const d = syncStaff(dec(), { ...S[0], endDate: '2026-12-13' }, '2026-12-10');
    expect(d.roster.s1['2026-12-11']).toBeDefined();
    expect(d.roster.s1['2026-12-14']).toBeUndefined();
    expect(d.visits[0].staffId).toBeNull();
  });
  it('出勤日数と有休の数え方', () => {
    expect(rosterTotals({ a: { plan: '○' }, b: { plan: '有' }, c: { plan: '▽' }, d: { plan: '－' } }, ['a', 'b', 'c', 'd'])).toEqual({ work: 3, rest: 1, paid: 1.5 });
  });
});

describe('毎月の5つの手順', () => {
  const ok = (...ids: string[]) => ({ ok: Object.fromEntries(ids.map((i) => [i, 'ok' as const])), memo: '', at: '', by: '' });
  // s1 に 3件、s2 に 0件の月曜日。1月は名簿と相性だけ確かめた状態
  const setup = () => {
    const d = month('2026-12', [visit('v1', '2026-12-14', 540, 's1', 'c1'), visit('v2', '2026-12-14', 630, 's1', 'c2'), visit('v3', '2026-12-14', 840, 's1', 'c1')]);
    const base = ctx({ '2026-12': d });
    const prep: MonthDoc = { ...createMonth(base, '2027-01'), visits: [], prep: true, compat: { c1: ok('s1', 's2'), c2: ok('s1', 's2') } };
    return ctx({ '2026-12': d, '2027-01': prep });
  };
  it('先月とくらべて、入る人・終わる人・お休みの人が分かる', () => {
    expect(personState({ ...S[0], startDate: '2027-01-05' }, '2027-01')?.state).toBe('new');
    expect(personState({ ...S[0], endDate: '2026-12-31' }, '2027-01')?.state).toBe('gone');
    expect(personState({ ...S[0], endDate: '2027-01-10' }, '2027-01')?.state).toBe('ends');
    expect(personState({ ...S[0], leaves: [{ from: '2027-01-10', to: '', note: '産休' }] }, '2027-01')?.state).toBe('leave');
    expect(personState(S[0], '2027-01')?.state).toBe('same');
    expect(personState({ ...S[0], endDate: '2026-10-31' }, '2027-01')).toBeNull();
  });
  it('案は3つで、ならす案は件数の多い人から相性 ○ の人へ移す', () => {
    const [same, even] = proposeMonth(setup(), '2027-01');
    expect(same.doc.visits.filter((v) => v.date === '2027-01-11').map((v) => v.staffId)).toEqual(['s1', 's1', 's1']);
    expect(same.doc.prep).toBeUndefined();
    expect(even.moved).toBeGreaterThan(0);
    expect(even.max).toBeLessThan(same.max);
    expect(even.doc.visits.every((v) => ['s1', 's2'].includes(v.staffId!))).toBe(true);
  });
  it('先に入れたお休みと、相性 × の人を避ける', () => {
    const c = setup();
    let d = applyOps(c.docs['2027-01'], [{ t: 'roster', staffId: 's1', date: '2027-01-11', cell: { plan: '有' } }]);
    d = { ...d, compat: { ...d.compat, c2: { ...ok('s2'), ok: { s1: 'ng', s2: 'ok' } } } };
    const [same] = proposeMonth({ ...c, docs: { ...c.docs, '2027-01': d } }, '2027-01');
    expect(same.doc.roster.s1['2027-01-11'].plan).toBe('有');
    expect(same.doc.visits.some((v) => v.staffId === 's1' && (v.date === '2027-01-11' || v.clientId === 'c2'))).toBe(false);
  });
  it('案を選んだあとも、元に戻せる。保留と確認の記録も同じ', () => {
    const c = setup();
    const a = c.docs['2027-01'];
    const b = applyOps(a, [buildOp(proposeMonth(c, '2027-01')[0].doc), { t: 'hold', kind: 'staff', id: 's1', value: { memo: 'x', at: '', by: '' } }, { t: 'checked', kind: 'staff', value: { at: '', by: '' } }]);
    expect(b.prep).toBeUndefined();
    expect(b.visits.length).toBeGreaterThan(0);
    const back = applyOps(b, diffOps(b, a));
    expect(back.prep).toBe(true);
    expect(back.visits).toEqual([]);
    expect(back.hold?.staff).toEqual({});
    expect(back.checked?.staff).toBeUndefined();
  });
  it('忙しさの段と、変わったところの言葉', () => {
    expect([0, 2, 3, 5, 6].map((n) => loadLevel(n, 6))).toEqual([0, 1, 2, 3, 4]);
    const a = dec();
    const b = applyOps(a, [{ t: 'put', visit: { ...a.visits[0], staffId: 's2' } }]);
    expect(changeLines(diffDocs(a, b), buildNames(S, C))[0]).toMatchObject({ kind: '担当', who: '春野　空様', before: '9:00 桃井', after: '9:00 藤咲' });
  });
});

describe('警告と候補', () => {
  it('重なり、相性 ×、件数の多さを知らせる', () => {
    const d = { ...dec(), compat: { c1: { ok: { s1: 'ng' as const }, memo: '', at: '', by: '' } } };
    d.visits.push(visit('x', '2026-12-14', 570, 's1', 'c2'));
    const t = warningsFor(ctx({ '2026-12': d }, { settings: { busyCount: 3 } }), '2026-12').map((w) => w.type);
    expect(t).toEqual(expect.arrayContaining(['overlap', 'ng', 'busy', 'unconfirmed']));
  });
  it('相性 × の人と、資格の合わない人は候補の上に来ない', () => {
    const d = { ...dec(), compat: { c1: { ok: { s2: 'ng' as const, s3: 'ok' as const }, memo: '', at: '', by: '' } } };
    const list = candidates(ctx({ '2026-12': d }), { ...d.visits[0], staffId: null });
    expect(list.filter((x) => x.ok).map((x) => x.staff.id)).toEqual(['s3', 's1']);
  });
  it('変更案は3つで、休む人には割り当てない', () => {
    const plans = proposePlans(ctx({ '2026-12': dec() }), { type: 'staff', staffId: 's1', date: '2026-12-14', part: 'all', mark: '有' }, 0, '2026-12-14');
    expect(plans.map((p) => p.key)).toEqual(['A', 'B', 'C']);
    for (const m of plans.flatMap((p) => p.moves)) if (m.after.date === '2026-12-14') expect(m.after.staffId).not.toBe('s1');
    expect(plans[2].moves.every((m) => m.after.date !== '2026-12-14')).toBe(true);
  });
  it('利用者様の都合では、今の担当ではない人を出す', () => {
    const [a] = proposePlans(ctx({ '2026-12': dec() }), { type: 'client', visitIds: ['v1'] }, 0, '2026-12-14');
    expect(a.moves[0].after).toMatchObject({ date: '2026-12-14', start: 540 });
    expect(a.moves[0].after.staffId).not.toBe('s1');
  });
});

describe('正式保存と従業員の画面', () => {
  const before = markPublished(null, dec(), '2026-12-01').doc;
  const after = applyOps(before, [{ t: 'put', visit: { ...before.visits[0], staffId: 's2', check: '確認', start: 550, end: 610 } }, { t: 'compat', clientId: 'c1', value: { ok: { s1: 'ng' }, memo: 'ひみつの理由', at: 'x', by: 'y' } }, { t: 'memo', memo: 'ひみつのメモ' }]);
  const { doc, changes } = markPublished(before, after, '2026-12-13');
  it('変わった訪問が赤字になり、その週の回数が進む', () => {
    expect(doc.visits.map((v) => !!v.red)).toEqual([true, false, false]);
    expect(doc.weekRevs['2026-12-14']).toEqual({ n: 2, date: '2026-12-13' });
    expect(doc.weekRevs['2026-12-21'].n).toBe(1);
  });
  it('LINE の文面に利用者様の名前が入らない', () => {
    const t = lineText(changes, buildNames(S, C), '担当が変わりました。', 'https://example.jp/s/x', { n: 2 }, '第2版（12/13 9:00 登録）');
    expect(t).toContain('②');
    expect(t).toContain('第2版');
    expect(t).toContain('藤咲');
    expect(t).not.toMatch(/春野|月岡/);
  });
  it('従業員に、相性・メモ・自宅・確認の印を送らない', () => {
    const pub: Publication = { id: 1, month: '2026-12', version: 2, doc, names: buildNames(S, C), changes, reason: '', lineText: 'x', publishedAt: '2026-12-13T00:00:00Z', publishedBy: '管理者' };
    const json = JSON.stringify(buildStaffView([pub], { c1: { lat: 36, lng: 139 }, c9: { lat: 1, lng: 2 } }, defaultSettings(), {}, '2026-12-14'));
    expect(json).not.toMatch(/ひみつ|秘密|管理者だけ|"ng"|check|home|c9|lineText/);
    expect(json).toContain('春野');
  });
});

describe('Excel', () => {
  it('出した行程表を読み直すと、同じ予定になる', async () => {
    const d = dec();
    const buf = await sheetXlsx([kouteiSheet({ '2026-12': d }, buildNames(S, C), '2026-12-14')]);
    const [w] = await parseKouteihyo(buf, '2026-12-14');
    expect(w.monday).toBe('2026-12-14');
    const out = applyWeeks([w], S, C, {});
    expect(out.docs['2026-12'].visits.map((v) => [v.date, v.start, v.end, v.staffId, v.clientId])).toEqual(d.visits.map((v) => [v.date, v.start, v.end, v.staffId, v.clientId]));
  });
  it('行程表ではないファイルは、何のファイルかを伝えて断る', async () => {
    const kinmu = await sheetXlsx([kinmuSheet(dec(), buildNames(S, C), {})]);
    await expect(readKouteihyo(kinmu, '2026-12-14')).rejects.toThrow(/行程表/);
    await expect(readKouteihyo(new Uint8Array([0x1f, 0x8b, 1]), '2026-12-14')).rejects.toThrow(/控え/);
    await expect(readKouteihyo(new Uint8Array([0xd0, 0xcf, 1]), '2026-12-14')).rejects.toThrow(/xlsx/);
    await expect(readKouteihyo(new Uint8Array([1, 2, 3]), '2026-12-14')).rejects.toThrow(/読めません/);
  });
  it('勤務表を作れる', async () => {
    const m = kinmuSheet(dec(), buildNames([...S.slice(0, 3), { ...S[3], inRoster: false }], C), { '2026-12-23': '架空の祝日' });
    expect(m.staffIds).toEqual(['s1', 's2', 's3']);
    expect((await sheetXlsx([m])).length).toBeGreaterThan(5000);
  });
  it('使用届は、丸囲みの図形を残したまま値が入る', async () => {
    const rec = (date: string, p: object): RecordRow => ({ staffId: 's1', date, data: { ...emptyRecord(), ...p }, updatedAt: '', updatedBy: '' });
    const records = [rec('2026-12-14', { car: 'private', km: '53.4', route: '自→<A>様→自' }), rec('2026-12-15', { car: 'company', meterStart: '100', meterEnd: '133.4', toll: '500' })];
    const input = { month: '2026-12', staff: S[0], doc: dec(), records, holidays: {}, settings: defaultSettings() };
    const rows = formDays('private', '2026-12', S[0], dec(), records);
    expect(rows[14].route).toBe('社用車');
    expect(rows[12].rest).toBe('週休');
    expect(yenFor(sumKm(rows), 20)).toBe(1068);
    for (const buf of [await kojinXlsx(input), await shayouXlsx({ ...input, vehicle: { id: 'x', number: '①', plate: '00-00', staffId: '', active: true, note: '', oil: [] } })]) {
      const zip = await JSZip.loadAsync(buf);
      expect(Object.keys(zip.files).some((f) => /drawings\/drawing\d+\.xml/.test(f))).toBe(true);
      expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('桃井');
    }
  });
});

it('距離はメーターの差を使い、なければ書いた距離を使う', () => {
  expect(kmOf({ meterStart: '100.2', meterEnd: '133.5', km: '' })).toBe(33.3);
  expect(kmOf({ meterStart: '100', meterEnd: '', km: '12' })).toBe(12);
  expect(yenFor(33.3, 20)).toBe(666);
  expect(yenFor(12.01, 20)).toBe(241);
  expect(emptyDoc('2026-12').visits).toEqual([]);
});
