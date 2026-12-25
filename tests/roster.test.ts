import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { emptyClient, emptyStaff } from '@/lib/defaults';
import { buildRoster, type BuildInput } from '@/lib/rosterBuild';
import { parseDays, parseRules, readRosterFile } from '@/lib/rosterRead';
import type { ImportWeek } from '@/lib/importer';

// 名前はすべて架空
async function book(sheets: Record<string, (string | number | null)[][]>) {
  const wb = new ExcelJS.Workbook();
  for (const [n, rows] of Object.entries(sheets)) wb.addWorksheet(n).addRows(rows);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const T = '2026-12-25';
const build = (p: Partial<BuildInput>) => buildRoster({ sources: [], staff: [], clients: [], vehicles: [], today: T, link: {}, idOf: (k) => k, ...p });
const rule = (days: string, time: string, minutes: string, license: string) => parseRules({ days, time, minutes, license }).map((r) => `${r.weekday} ${r.start} ${r.minutes} ${r.license} ${r.frequency}`);

const STAFF = [['名前', '資格', '勤務形態', '勤務曜日', '手移動段'], ['桃井花', '看護師', '常勤', '月～土', '車'], ['桜庭　蓮', '作業療法士', '非常勤\n8:30～15:15', '月･金', '車']];
const CLIENTS = [['', '利用者名', '郵便番号', '住所', '電話番号', '訪問曜日', '時間', '時間', '訪問資格', '桃井', '桜庭', '備考'], [1, '春野 空', 3210000, '架空町1', '000', '月・金', '月17～金16：30～', 30, '月看護師・金OT', '○', '×', '複数名'], [2, '月岡 海', null, '架空町2', '', '未', null, null, '看護師', '○', '○', null]];

describe('過去のExcelから名簿を読む', () => {
  it('曜日・時刻・資格のいろいろな書き方を読む', () => {
    expect(parseDays('月～土')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(parseDays('月･金')).toEqual([1, 5]);
    expect(rule('火　隔週', '14：30～', '30', '看護師')).toEqual(['2 14:30 30 Ns biweekly']);
    expect(rule('火 2ヶ月1回', '0.375', '30', '看護師')).toEqual(['2 9:00 30 Ns bimonthly']);
    expect(rule('火・木・金', '火1630木16金1430', '30', '火金看護師木OT')).toEqual(['2 16:30 30 Ns weekly', '4 16:00 30 OT weekly', '5 14:30 30 Ns weekly']);
    expect(rule('月', '13：15～', '30', 'OT・月1看護師')).toEqual(['1 13:15 30 any weekly']);
    expect(rule('水', '10:00～11:00', '', 'Ns')).toEqual(['3 10:00 60 Ns weekly']);
    expect(rule('未', '', '', '看護師')).toEqual([]);
    expect(rule('水　月1', '11：00～', '60', '看護師')).toEqual(['3 11:00 60 Ns monthly']);
    expect(rule('金　月２', '10：30～', '60', '看護師')).toEqual(['5 10:30 60 Ns biweekly']);
    expect(rule('月1回受診日', '15：00～', '30', '看護師')).toEqual([]);
    expect(rule('月・水・金', '月金13～水16', '45', '看護師　同行OT可')).toEqual(['1 13:00 45 Ns weekly', '3 16:00 45 Ns weekly', '5 13:00 45 Ns weekly']);
    expect(rule('水', '16：00～', '40', '月１OT')).toEqual(['3 16:00 40 any weekly']);
    expect(rule('月', '9：00～', '30', '社会福祉士')).toEqual(['1 9:00 30 other weekly']);
  });
  it('職員の表と利用者様の表を見分けて、相性まで読む', async () => {
    const s = await readRosterFile('a.xlsx', await book({ Sheet1: STAFF }), T);
    const c = await readRosterFile('b.xlsx', await book({ Sheet1: CLIENTS }), T);
    expect([s, c].map((f) => f.sources[0].type === 'table' && f.sources[0].kind)).toEqual(['staff', 'clients']);
    expect(c.sources[0].type === 'table' && c.sources[0].unused).toEqual(['電話番号']);
    const r = build({ sources: [...c.sources, ...s.sources] });
    expect(r.staff.map((x) => [x.value.name, x.value.short, x.value.license, x.value.employment, x.value.workTo])).toEqual([['桃井　花', '桃井', 'Ns', '常勤', '17:30'], ['桜庭　蓮', '桜庭', 'OT', '非常勤', '15:15']]);
    expect(r.clients[0].value).toMatchObject({ name: '春野 空', postal: '3210000', address: '架空町1', note: '複数名', given: { ok: { 's:桃井花': 'ok', 's:桜庭蓮': 'ng' } } });
    expect(r.clients[0].value.rules.map((x) => [x.weekday, x.start, x.license])).toEqual([[1, '17:00', 'Ns'], [5, '16:30', 'OT']]);
    expect(r.clients[1].value.note).toContain('未');
    // 入れたあとにもう一度読んでも、増えも変わりもしない
    const again = build({ sources: [...c.sources, ...s.sources], staff: r.staff.map((x) => x.value), clients: r.clients.map((x) => x.value) });
    expect([...again.staff, ...again.clients].map((x) => x.state)).toEqual(['same', 'same', 'same', 'same']);
  });
  it('印刷用にくり返す見出しがあっても相性と職種を読み、職員のお名前も列から足す', async () => {
    const head = CLIENTS[0].slice(0, 11).concat(null);
    const { sources } = await readRosterFile('c.xlsx', await book({ Sheet1: [head, ...CLIENTS.slice(1, 2), [null, ...head.slice(1)], ...CLIENTS.slice(2)] }), T);
    const r = build({ sources });
    expect(r.clients.map((x) => [x.value.jobs, x.value.given?.ok])).toEqual([['月看護師・金OT', { 's:桃井': 'ok', 's:桜庭': 'ng' }], ['看護師', { 's:桃井': 'ok', 's:桜庭': 'ok' }]]);
    expect(r.staff.map((x) => x.value.short)).toEqual(['桃井', '桜庭']);
  });
  it('職員の職種は書かれたとおりに入り、訪問の区分も決まる', async () => {
    const { sources } = await readRosterFile('s.xlsx', await book({ Sheet1: [['氏名', '職種'], ['桃井　花', '看護師'], ['白石　凛', '社会福祉士'], ['藤咲　葵', '事務'], ['桜庭　蓮', 'OT']] }), T);
    expect(sources[0]).toMatchObject({ kind: 'staff' });
    const r = build({ sources: sources.map((x) => (x.type === 'table' ? { ...x, kind: 'staff' as const } : x)) });
    expect(r.staff.map((x) => [x.value.job, x.value.license])).toEqual([['看護師', 'Ns'], ['社会福祉士', 'other'], ['事務', 'other'], ['作業療法士', 'OT']]);
    const seen = build({ sources: sources.map((x) => (x.type === 'table' ? { ...x, kind: 'staff' as const } : x)), staff: [{ ...emptyStaff('s1', 1), name: '白石　凛', short: '白石' }] });
    expect(seen.staff.find((x) => x.value.id === 's1')).toMatchObject({ state: 'diff', diffs: [['職種', '看護師', '社会福祉士']], over: { license: 'other' } });
  });
  it('1文字違いでも、曜日と時刻が同じなら同じ方とみる。別の方にも戻せる', async () => {
    const { sources } = await readRosterFile('b.xlsx', await book({ 名簿: [['利用者名', '住所', '訪問曜日', '時間', '訪問資格'], ['春野 空美', '架空町1', '月', '9：00～', '看護師']] }), T);
    const cur = { ...emptyClient('c1', 1), name: '春野空実' };
    const visits = { c1: [{ weekday: 1, start: '9:00', minutes: 30, license: 'any' as const, frequency: 'weekly' as const, people: 1, note: '' }] };
    expect(build({ sources, clients: [cur], visits }).clients[0]).toMatchObject({ assumed: 'c1', value: { id: 'c1', address: '架空町1', aliases: ['春野 空美'] } });
    expect(build({ sources, clients: [cur], visits, link: { 'c:春野空美': '' } }).clients[0].state).toBe('new');
    expect(build({ sources, clients: [cur] }).clients[0].state).toBe('new');
  });
  it('今の名簿は変えず、空きだけを埋めて、違うところは別に見せる', async () => {
    const { sources } = await readRosterFile('b.xlsx', await book({ 名簿: CLIENTS }), T);
    const cur = { ...emptyClient('c1', 1), name: '春野　空', address: '前の住所', lat: 36, lng: 139 };
    const other = { ...emptyClient('c2', 2), name: '森下　光' };
    const r = build({ sources, clients: [cur, other] });
    expect(r.clients[0]).toMatchObject({ state: 'diff', diffs: [['住所', '前の住所', '架空町1']], value: { id: 'c1', address: '前の住所', postal: '3210000', lat: 36 }, over: { address: '架空町1', lat: null } });
    expect(r.missing.clients).toEqual(['森下　光']);
    const linked = build({ sources, clients: [cur, other], link: { 'c:月岡海': 'c2' } });
    expect(linked.clients[1].value).toMatchObject({ id: 'c2', name: '森下　光', aliases: ['月岡 海'], address: '架空町2' });
  });
  it('出勤簿と使用届から、お名前と社有車を読む', async () => {
    const attend = await book({ 桃井: [[null, null, '訪看　花みずきプラス', null, '出　　勤　　簿　(常勤者用）'], [null, '申請者', null, '承認印', '所長印'], [], [null, null, '桃井　花  印']] });
    const car = await book({ 原本: [['○'], [], ['車両No. ', null, '社有車貸与使用届'], ['申請者', null, '印']], '①桃井': [['①'], [], ['車両No. 00-01', null, '社有車貸与使用届', '承認印'], ['申請者', '桃井　花', '印']] });
    const sources = [...(await readRosterFile('a.xlsx', attend, T)).sources, ...(await readRosterFile('b.xlsx', car, T)).sources];
    const r = build({ sources, staff: [{ ...emptyStaff('s1', 1), name: '桃井　花', short: '桃井' }] });
    expect(r.vehicles.map((x) => [x.value.number, x.value.plate, x.value.staffId])).toEqual([['①', '00-01', 's1']]);
    expect(r.staff).toHaveLength(1);
    expect(r.staff[0]).toMatchObject({ state: 'fill', fills: ['使う車'], value: { vehicleId: 'v:00-01' } });
  });
  it('行程表のくり返しから、いつもの訪問を読む。1回だけの日は条件にしない', () => {
    const week = (monday: string, i: number): ImportWeek => ({
      sheet: monday, monday, rev: null, copy: false, conference: [], rows: [0, 1, 2, 3, 4, 5].map((day) => ({ day, staff: '桃井', allOff: day > 3 })),
      items: [{ day: 0, start: 540 }, ...(i % 2 ? [{ day: 2, start: 600 }] : []), ...(i === 0 ? [{ day: 3, start: 600 }] : [])].map((x) => ({ ...x, staff: '桃井', end: x.start + 60, text: '春野空', kind: 'visit' as const, star: false, support: false, red: false, lost: false, color: '' })),
    });
    const weeks = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'].map(week);
    const r = build({ sources: [{ file: 'k', sheet: '', type: 'weeks', weeks }] });
    expect(r.staff[0].value).toMatchObject({ short: '桃井', workdays: [1, 2, 3, 4] });
    expect(r.clients[0].value.rules.map((x) => [x.weekday, x.start, x.minutes, x.frequency])).toEqual([[1, '9:00', 60, 'weekly'], [3, '10:00', 60, 'biweekly']]);
  });
  it('名簿に使えないExcelは断る', async () => {
    await expect(readRosterFile('a', await book({ a: [['メモ'], ['あ']] }), T)).rejects.toThrow(/見つかりません/);
  });
});
