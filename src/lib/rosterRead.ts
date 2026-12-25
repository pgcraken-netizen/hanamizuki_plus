import { cellsOf, openBook, weeksIn, type Book, type ImportWeek } from './importer';
import { hm, parseHm } from './time';
import { licenseOfJob } from './defaults';
import type { License, VisitRule } from './types';

/** 過去の Excel（名簿・相性表・行程表・出勤簿・使用届）から、名簿に使える情報を読む。画面の中だけで動く */

export interface StaffLine { name: string; short?: string; job?: string; license?: License; employment?: string; workdays?: number[]; workFrom?: string; workTo?: string; transport?: string; homeAddress?: string; startDate?: string; endDate?: string; note?: string }
export interface ClientLine { name: string; postal?: string; address?: string; jobs?: string; rules?: VisitRule[]; startDate?: string; endDate?: string; note?: string; compat?: Record<string, 'ok' | 'ng'> }

export type Source = { file: string; sheet: string } & (
  | { type: 'table'; kind: 'staff' | 'clients'; sure: boolean; staff: StaffLine[]; clients: ClientLine[]; used: string[]; unused: string[] }
  | { type: 'weeks'; weeks: ImportWeek[] }
  | { type: 'form'; staff: StaffLine; plate: string; number: string; label: string }
);
export interface RosterFile { name: string; sources: Source[]; skipped: string[] }

const flat = (s: string) => s.normalize('NFKC').replace(/[〜～−–—]/g, '~').replace(/\s/g, '');
const clean = (s: string) => s.replace(/[\s　]+/g, ' ').trim();
const DAYS = '日月火水木金土';
const day = (c: string) => DAYS.indexOf(c);

/** 「月～土」「月・水」「火　隔週」などの曜日 */
export function parseDays(text: string): number[] {
  const s = flat(text).replace(/\d+[ヶケかカヵ箇]月/g, '').replace(/月に?\d回?|隔月|曜日?|祝日?|(受診|休診|定休|指定)日/g, '');
  if (/毎日/.test(s)) return [0, 1, 2, 3, 4, 5, 6];
  if (/平日/.test(s)) return [1, 2, 3, 4, 5];
  const out = new Set<number>();
  for (const m of s.matchAll(/([日月火水木金土])(?:~([日月火水木金土]))?/g)) {
    const a = day(m[1]);
    const b = m[2] ? day(m[2]) : a;
    for (let d = a, i = 0; i < 7; d = (d + 1) % 7, i++) {
      out.add(d);
      if (d === b) break;
    }
  }
  return [...out].sort();
}

const frequency = (text: string): VisitRule['frequency'] => {
  const s = flat(text);
  if (/2[ヶケかカヵ箇]月|二[ヶケかカヵ箇]月|隔月/.test(s)) return 'bimonthly';
  if (/隔週|2週に?1|月に?2(?!\d|:)/.test(s)) return 'biweekly';
  if (/月に?1(?!\d|:)|第[1-5一二三四五]/.test(s)) return 'monthly';
  return 'weekly';
};

const T = String.raw`(?:\d{1,2}:\d{2}|\d{1,2}時(?:\d{1,2}分?|半)?|\d{3,4}|\d{1,2})`;
const toMin = (s: string) => {
  const m = /^(\d{1,2})(?::|時)?(\d{2}|半)?/.exec(/^\d{3}$/.test(s) ? `0${s}` : s);
  return m ? parseHm(`${m[1]}:${m[2] === '半' ? '30' : (m[2] ?? '00')}`) : null;
};

/** 「15:00～」「月17～金16:30～」「火1630木16金1430」。曜日のない時刻は -1 に入れる */
export function parseTimes(text: string): Map<number, { start: number; end: number | null }> {
  const out = new Map<number, { start: number; end: number | null }>();
  if (/^0?\.\d+$/.test(text.trim())) return out.set(-1, { start: Math.round(Number(text) * 1440), end: null });
  for (const m of flat(text).matchAll(new RegExp(`([${DAYS}曜・、,/]*)(${T})(?:~(${T}))?`, 'g'))) {
    const start = toMin(m[2]);
    if (start === null) continue;
    const v = { start, end: m[3] ? toMin(m[3]) : null };
    const days = parseDays(m[1]);
    for (const d of days.length ? days : [-1]) if (!out.has(d)) out.set(d, v);
  }
  return out;
}

const JOB_WORD: Record<string, string> = { ns: '看護師', ot: '作業療法士', pt: '理学療法士', st: '言語聴覚士' };
const jobName = (s: string) => JOB_WORD[flat(s).toLowerCase()] ?? clean(s);
/** 「月看護師・金OT」「看護師」。曜日のない資格は -1 に入れ、2つあれば「どちらでも」 */
export function parseLicense(text: string): Map<number, VisitRule['license']> {
  const out = new Map<number, VisitRule['license']>();
  const monthly = /月に?\d/.test(flat(text));
  for (const m of flat(text).replace(/同行[^・、,]*可/g, '').replace(/月に?\d回?/g, '').matchAll(new RegExp(`([${DAYS}曜・、,/]*)(准?看護師|看護|ナース|Ns|OT|PT|ST|作業療法士?|理学療法士?|言語聴覚士|リハビリ?|社会福祉士|精神保健福祉士|介護福祉士|事務)`, 'gi'))) {
    const l = licenseOfJob(m[2]);
    const days = parseDays(m[1]);
    for (const d of days.length ? days : [-1]) out.set(d, out.has(d) && out.get(d) !== l ? 'any' : l);
  }
  // 「月1OT」だけのときは、ほかの回は別の職種とみて、どちらでもよいことにする
  if (monthly && out.size === 1 && out.has(-1)) out.set(-1, 'any');
  return out;
}

/** 曜日・時刻・長さ・資格の欄から、訪問の条件を組み立てる */
export function parseRules(x: { days: string; time: string; minutes: string; license: string }): VisitRule[] {
  const times = parseTimes(x.time);
  const lic = parseLicense(x.license);
  const days = parseDays(x.days);
  const freq = frequency(x.days);
  const mins = Number(/\d+/.exec(flat(x.minutes))?.[0] ?? 0);
  const list = days.length ? days : [...times.keys()].filter((d) => d >= 0);
  return list.flatMap((weekday) => {
    const t = times.get(weekday) ?? times.get(-1);
    if (!t) return [];
    const minutes = mins || (t.end && t.end > t.start ? t.end - t.start : 30);
    return [{ weekday, start: hm(t.start), minutes, license: lic.get(weekday) ?? lic.get(-1) ?? 'any', frequency: freq, people: 1, note: '' }];
  });
}

function dateOf(s: string): string {
  const t = flat(s);
  if (/^\d{5}(\.\d+)?$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000).toISOString().slice(0, 10);
  const m = /^(\d{4}|[RH]\d{1,2}|令和\d{1,2}|平成\d{1,2})[年./-](\d{1,2})[月./-](\d{1,2})/i.exec(t);
  if (!m) return '';
  const n = Number(m[1].replace(/\D/g, ''));
  const y = /^\d/.test(m[1]) ? n : /^(R|令)/i.test(m[1]) ? 2018 + n : 1988 + n;
  const d = `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return Number.isNaN(Date.parse(d)) ? '' : d;
}

/* ---------- 表の形の名簿 ---------- */

type Col = 'name' | 'sei' | 'mei' | 'postal' | 'address' | 'days' | 'time' | 'minutes' | 'license' | 'employment' | 'transport' | 'short' | 'start' | 'end' | 'note' | 'no' | 'skip';
const HEAD: [Col, RegExp][] = [
  ['skip', /カナ|かな|フリガナ|ふりがな|生年月日|年齢|性別|電話|TEL|携帯|FAX|メール|保険|負担|家族|緊急|口座/i],
  ['sei', /^(姓|名字|苗字)$/], ['mei', /^名$/],
  ['short', /表示名|略称|表に出す名前/],
  ['name', /^(お?名前|氏名|(利用者|患者|顧客|お客様|職員|従業員|スタッフ)(様)?(氏?名|の?お?名前)?|.{0,8}氏名)$/],
  ['postal', /郵便|〒/], ['address', /住所|所在地/],
  ['days', /曜日/], ['minutes', /(所要|訪問|滞在|サービス)時間|分数|\(分\)|^分$/], ['time', /時間|時刻|開始$/],
  ['license', /資格|職種|職名/], ['employment', /勤務形態|雇用|働き方|常勤/], ['transport', /移動|通勤|手段/],
  ['start', /入職|入社|採用|(利用|サービス|契約)開始|契約日/], ['end', /退職|退社|(利用|サービス|契約)終了|終了日/],
  ['note', /備考|メモ|特記|注意/], ['no', /^(No\.?|番号|#)$/i],
];
const colOf = (h: string): Col | null => HEAD.find(([, re]) => re.test(h))?.[0] ?? null;
const STAFF_HEAD = /(?<!訪問|訪問する)(職種|職名|資格)|職員|従業員|スタッフ|勤務|雇用|移動|手段|入職|退職|入社|退社/;
const CLIENT_HEAD = /訪問する職種|利用者|患者|顧客|お客様|訪問曜日|訪問資格|介護度|主治医|ケアマネ|契約/;
const mark = (s: string) => (/^[○〇◯⚪o◎]$/i.test(s.trim()) ? 'ok' : /^[×✕✖xX☓╳]$/.test(s.trim()) ? 'ng' : null);

function readTable(file: string, sheet: string, grid: string[][]): Source | null {
  let top = -1;
  let cols: (Col | null)[] = [];
  for (let r = 0; r < Math.min(20, grid.length); r++) {
    const c = grid[r].map((v) => (v.trim() ? colOf(flat(v)) : null));
    const has = (k: Col) => c.includes(k);
    if ((has('name') || (has('sei') && has('mei'))) && c.filter((k) => k && !['no', 'mei', 'skip'].includes(k)).length >= 2) {
      top = r;
      cols = c;
      break;
    }
  }
  if (top < 0) return null;
  const heads = grid[top].map(flat);
  // 印刷用に、途中でくり返す見出しの行は除く
  const rows = grid.slice(top + 1).filter((r) => r.filter((v, i) => v.trim() && flat(v) === heads[i]).length < 3);
  const values = (i: number) => rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
  // 「時間」の列が2つあるときは、30・60 のような数だけの列を長さとみなす
  cols = cols.map((k, i) => (k !== 'time' && k !== 'minutes' ? k : values(i).length > 0 && values(i).every((v) => /^\d{2,3}分?$/.test(flat(v)) && parseInt(flat(v), 10) <= 240) ? 'minutes' : 'time'));
  // 見出しが職員の名前で、中身が ○× の列は相性
  const compat = cols.flatMap((k, i) => (k === null && heads[i] && values(i).length > 0 && values(i).every((v) => mark(v)) ? [i] : []));
  const col = (k: Col) => cols.indexOf(k);
  const get = (r: string[], k: Col) => (col(k) < 0 ? '' : (r[col(k)] ?? '').trim());
  const all = heads.join(' ');
  const staffPts = Number(STAFF_HEAD.test(all)) * 2 + Number(/職員|従業員|スタッフ/.test(`${sheet} ${file}`));
  const clientPts = Number(CLIENT_HEAD.test(all)) * 2 + Number(compat.length > 0) * 2 + Number(/利用者|顧客|患者|相性/.test(`${sheet} ${file}`));
  const staff: StaffLine[] = [];
  const clients: ClientLine[] = [];
  for (const r of rows) {
    const name = clean(col('name') >= 0 ? get(r, 'name') : `${get(r, 'sei')} ${get(r, 'mei')}`).replace(/[ ]?(様|さん)$/, '');
    if (!name || !/\p{L}/u.test(name) || /^(合計|計|小計|平均|記入例)$/.test(flat(name)) || colOf(flat(name)) === 'name') continue;
    const note = clean(get(r, 'note'));
    const base = { name, ...(dateOf(get(r, 'start')) && { startDate: dateOf(get(r, 'start')) }), ...(dateOf(get(r, 'end')) && { endDate: dateOf(get(r, 'end')) }) };
    const emp = flat(get(r, 'employment'));
    const range = new RegExp(`(${T})~(${T})`).exec(`${emp} ${flat(get(r, 'time'))}`);
    const workdays = parseDays(get(r, 'days'));
    const from = range ? toMin(range[1]) : null;
    const to = range ? toMin(range[2]) : null;
    const lic = get(r, 'license');
    staff.push({
      ...base, ...(get(r, 'short') && { short: clean(get(r, 'short')) }), ...(lic && { job: jobName(lic), license: licenseOfJob(lic) }),
      ...(emp && { employment: /非常勤|パート/.test(emp) ? '非常勤' : /常勤|正社員|正職員/.test(emp) ? '常勤' : clean(get(r, 'employment')) }), ...(workdays.length > 0 && { workdays }),
      ...(from !== null && to !== null && to > from && { workFrom: hm(from), workTo: hm(to) }), ...(get(r, 'transport') && { transport: clean(get(r, 'transport')) }),
      ...(get(r, 'address') && { homeAddress: clean(get(r, 'address')) }),
      note,
    });
    const given = { days: get(r, 'days'), time: get(r, 'time'), minutes: get(r, 'minutes'), license: lic };
    const rules = parseRules(given);
    // 条件の形に直しきれない書き方は、元の文字をメモに残す
    const left = [given.days && !rules.length ? `訪問：${clean([given.days, given.time, given.minutes && `${flat(given.minutes)}分`].filter(Boolean).join(' '))}` : ''].filter(Boolean);
    const marks = compat.flatMap((i) => (mark(r[i] ?? '') ? [[clean(grid[top][i]).replace(/ /g, ''), mark(r[i])!] as const] : []));
    clients.push({ ...base, ...(get(r, 'postal') && { postal: flat(get(r, 'postal')).replace(/\D/g, '') }), ...(get(r, 'address') && { address: clean(get(r, 'address')) }), ...(lic && { jobs: clean(lic.normalize('NFKC')) }), ...(rules.length > 0 && { rules }), note: [note, ...left].filter(Boolean).join('。'), ...(marks.length > 0 && { compat: Object.fromEntries(marks) }) });
  }
  if (!staff.length) return null;
  const isUsed = (i: number) => compat.includes(i) || !!(cols[i] && !['skip', 'no'].includes(cols[i]!));
  return {
    file, sheet, type: 'table', kind: staffPts > clientPts ? 'staff' : 'clients', sure: staffPts !== clientPts, staff, clients,
    used: heads.filter((h, i) => h && isUsed(i) && !compat.includes(i)).concat(compat.length ? [`相性の○×（${compat.length}名分）`] : []),
    unused: heads.filter((h, i) => h && cols[i] !== 'no' && !isUsed(i)),
  };
}

/* ---------- 出勤簿・使用届 ---------- */

function readForm(file: string, sheet: string, grid: string[][]): Source | null | 'blank' {
  const top = grid.slice(0, 7);
  const text = flat(top.flat().join(' '));
  const kind = /社有車貸与使用届/.test(text) ? 'company' : /個人所有車両使用届/.test(text) ? 'private' : /出勤簿/.test(text) ? 'attend' : null;
  if (!kind) return null;
  let name = '';
  for (const r of top) {
    const i = r.findIndex((v) => flat(v) === '申請者');
    if (kind !== 'attend' && i >= 0) name = r.slice(i + 1).map(clean).find((v) => v && v !== '印') ?? '';
    // 出勤簿は「申請者」の下のマスに「お名前　印」と入っている
    if (kind === 'attend') name ||= clean(r.map(clean).find((v) => /.{2,} ?印$/.test(v) && !/承認|所長/.test(v)) ?? '').replace(/ ?印$/, '');
  }
  const plate = /車両No\.?([0-9A-Za-zぁ-ん-]+?)(?=社有車|承認|所長|$)/.exec(text)?.[1] ?? '';
  const number = kind === 'company' ? (/[①-⑳]/.exec(grid.slice(0, 3).flat().join(' '))?.[0] ?? /[①-⑳]/.exec(sheet)?.[0] ?? '') : '';
  if (!name && !plate) return 'blank';
  return {
    file, sheet, type: 'form', plate, number, label: kind === 'company' ? '社有車貸与使用届' : kind === 'private' ? '個人所有車両使用届' : '出勤簿',
    staff: { name, ...(kind === 'attend' && /常勤者用/.test(text) && { employment: /非常勤者用/.test(text) ? '非常勤' : '常勤' }), ...(kind === 'private' && { transport: '車' }) },
  };
}

function gridOf(book: Book, xml: string): string[][] {
  const grid: string[][] = [];
  for (const [k, x] of cellsOf(xml, book.shared, book.xfs)) {
    const [r, c] = k.split(',').map(Number);
    if (r > 2000 || c > 120) continue;
    (grid[r - 1] ??= [])[c - 1] = x.v;
  }
  return Array.from(grid, (r) => Array.from(r ?? [], (v) => v ?? ''));
}

export async function readRosterFile(name: string, buf: ArrayBuffer | Uint8Array, today: string): Promise<RosterFile> {
  const book = await openBook(buf);
  const { weeks } = weeksIn(book, today);
  const out: RosterFile = { name, sources: [], skipped: [] };
  if (weeks.length) out.sources.push({ file: name, sheet: `${weeks.length}週分`, type: 'weeks', weeks });
  const known = new Set(weeks.map((w) => w.sheet));
  for (const s of book.sheets) {
    if (known.has(s.title) || !s.xml) continue;
    const grid = gridOf(book, s.xml);
    const src = readForm(name, s.title.trim(), grid) ?? (weeks.length ? null : readTable(name, s.title.trim(), grid));
    if (src && src !== 'blank') out.sources.push(src);
    else out.skipped.push(s.title.trim());
  }
  if (!out.sources.length) {
    const t = flat(`${book.sheets.map((s) => s.title).join('')}${book.shared.join('')}`);
    throw new Error(/勤務表/.test(t) ? '勤務表には、名簿に使える情報がありません。名簿・行程表・出勤簿・使用届のExcelを選んでください' : 'お名前の表が見つかりませんでした。見出しの行に「名前」「利用者名」「住所」などがあるExcelを選んでください');
  }
  return out;
}
