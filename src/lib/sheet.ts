import { KIND_COLOR, LUNCH_COLOR, SUPPORT_COLOR, TINT_COLOR } from './defaults';
import { DAY_END, DAY_START, LUNCH } from './engine';
import { WD, dayOf, daysIn, hm, maru, md, monthOf, parseHm, weekDates, weekday } from './time';
import type { MonthDoc, Names, Visit } from './types';

/** 帳票1枚を表す共通の形。画面（SVG）・Excel・PowerPoint・印刷が、すべてここから作られる */
export type Line = '' | 'thin' | 'medium' | 'dashed' | 'dotted';

export interface Cell {
  r: number;
  c: number;
  rs?: number;
  cs?: number;
  text?: string | number;
  /** Excel だけに入れる数式。画面には text を出す */
  formula?: string;
  fill?: string;
  color?: string;
  size?: number;
  bold?: boolean;
  h?: 'left' | 'center' | 'right';
  vertical?: boolean;
  /** 上・右・下・左 */
  b?: [Line, Line, Line, Line];
  /** 画面の操作に使う目印 */
  visitId?: string;
}

export interface SheetModel {
  name: string;
  /** 列幅（Excel の単位） */
  cols: number[];
  /** 行の高さ（ポイント） */
  rows: number[];
  cells: Cell[];
  orientation: 'portrait' | 'landscape';
  font: string;
  /** Excel だけに出す右端の列の数 */
  extraCols?: number;
}

export const PX_PER_COL = 8;
export const PX_PER_PT = 4 / 3;

/* ---------- 行程表 ---------- */

/** G列から始まる時刻の列。9〜13時は10分、13:00〜15:30は5分、15:30〜17:30は10分刻み */
export const TIME_COLS: number[] = [];
for (let t = DAY_START; t < DAY_END; t += t >= 780 && t < 930 ? 5 : 10) TIME_COLS.push(t);
const FIRST = 7;
const LAST = FIRST + TIME_COLS.length - 1;

/** 時刻を列番号にする。刻みの途中の時刻は手前の列に寄せる */
export function timeToCol(min: number) {
  if (min >= DAY_END) return LAST + 1;
  let i = TIME_COLS.findIndex((t) => t > min);
  if (i < 0) i = TIME_COLS.length;
  return FIRST + Math.max(0, i - 1);
}
export const colToTime = (c: number) => (c > LAST ? DAY_END : TIME_COLS[Math.max(0, c - FIRST)]);

export interface RowInfo {
  row: number;
  date: string;
  staffId: string | null;
}

export interface KouteiSheet extends SheetModel {
  rowInfo: RowInfo[];
  timeCols: { first: number; last: number };
}

const COLS = [1.75, 1.38, 1, 1, 1, 1, ...Array(18).fill(1.75), ...Array(6).fill(0.75), ...Array(30).fill(0.88), ...Array(12).fill(1.75), 1, 1, 1, 1, 1.38, 4.5, 5.5];
const NAME_R = LAST + 1;
export const COUNT_COL = NAME_R + 5;
const TOTAL_COL = COUNT_COL + 1;

export function colName(n: number) {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

export function visitText(v: Visit, names: Names) {
  const base = v.kind === 'visit' ? (names.clients[v.clientId ?? '']?.name ?? v.title ?? '').replace(/[\s　]/g, '') : (v.title ?? '');
  const onGrid = TIME_COLS.includes(v.start) ? '' : `${hm(v.start)} `;
  return `${onGrid}${base}${v.star ? '★' : ''}`;
}

export function visitFill(v: Visit, names: Names) {
  if (v.support) return SUPPORT_COLOR;
  if (v.color) return v.color;
  if (v.kind === 'visit') return names.clients[v.clientId ?? '']?.color || KIND_COLOR.visit;
  return KIND_COLOR[v.kind];
}

const HALF_HOURS = Array.from({ length: 17 }, (_, i) => DAY_START + i * 30).filter((t) => t < LUNCH[0] || t >= LUNCH[1]);

/** その日に出す職員の行。平日は勤務曜日の人全員、土曜などは出勤する人だけ */
export function staffRows(doc: MonthDoc | undefined, names: Names, date: string): string[] {
  if (!doc) return [];
  const wd = weekday(date);
  const has = new Set<string>();
  for (const v of doc.visits) {
    if (v.date !== date) continue;
    if (v.staffId) has.add(v.staffId);
    else if (v.fromStaffId) has.add(v.fromStaffId);
  }
  return Object.keys(names.staff)
    .filter((id) => {
      if (has.has(id)) return true;
      const cell = doc.roster[id]?.[date];
      if (!cell) return false;
      if (['○', '△', '▽'].includes(cell.plan)) return true;
      return wd >= 1 && wd <= 5 && names.staff[id].workdays.includes(wd);
    })
    .sort((a, b) => names.staff[a].sort - names.staff[b].sort);
}

function offBands(doc: MonthDoc, names: Names, staffId: string, date: string): [number, number][] {
  const plan = doc.roster[staffId]?.[date]?.plan;
  const bands: [number, number][] = [];
  if (plan === '－' || plan === '有') bands.push([DAY_START, DAY_END]);
  else {
    if (plan === '△') bands.push([DAY_START, LUNCH[0]]);
    if (plan === '▽') bands.push([LUNCH[1], DAY_END]);
    const to = parseHm(names.staff[staffId]?.workTo ?? '');
    if (to !== null && to < DAY_END) bands.push([to, DAY_END]);
    for (const v of doc.visits) if (v.kind === 'off' && v.staffId === staffId && v.date === date) bands.push([v.start, v.end]);
  }
  return bands;
}

function textSize(text: string, minutes: number) {
  const n = Array.from(text).length;
  if (minutes >= 50) return n <= 8 ? 7 : n <= 11 ? 5.5 : 4.5;
  return n <= 4 ? 7 : n === 5 ? 5.5 : n === 6 ? 4.5 : 4;
}

export function kouteiSheet(docs: Record<string, MonthDoc>, names: Names, monday: string, opt: { days?: string[]; showOpenRow?: boolean } = {}): KouteiSheet {
  const all = weekDates(monday);
  const dates = opt.days ?? all;
  const cells: Cell[] = [];
  const rows: number[] = [6, 6, 6, 6, 6, 32.25];
  const rowInfo: RowInfo[] = [];

  const revs = [...new Set(dates.map(monthOf))].map((m) => docs[m]?.weekRevs[monday]).filter((x): x is { n: number; date: string } => !!x);
  if (revs.length) {
    const n = revs.reduce((a, x) => a + x.n, 0) - (revs.length - 1);
    const last = revs.map((x) => x.date).sort().pop()!;
    cells.push({ r: 1, c: 1, rs: 5, cs: 15, text: n > 1 ? `${maru(n)}　${md(last)}` : maru(n), size: 22, h: 'center' });
  }
  cells.push({ r: 1, c: 16, rs: 5, cs: 39, text: '行程表', size: 28, h: 'center' });
  const end = dates[dates.length - 1];
  const span = dates.length > 1 ? `${Number(dates[0].slice(0, 4))}年${jp(dates[0])}～${jp(end)}` : `${Number(dates[0].slice(0, 4))}年${jp(dates[0])}（${WD[weekday(dates[0])]}）`;
  cells.push({ r: 1, c: 55, rs: 5, cs: 22, text: span, size: 12, h: 'center' });

  let r = 7;
  const header = () => {
    const line = (l: Line, rr: Line): [Line, Line, Line, Line] => ['medium', rr, 'medium', l];
    cells.push({ r, c: 1, b: line('medium', 'thin') }, { r, c: 2, b: line('thin', 'thin') }, { r, c: 3, cs: 4, b: line('thin', 'thin') });
    for (const t of HALF_HOURS) cells.push({ r, c: timeToCol(t), cs: timeToCol(t + 30) - timeToCol(t), text: t % 60 === 0 ? `${t / 60}時` : undefined, size: 7, h: 'left', b: line('thin', 'thin') });
    cells.push({ r, c: timeToCol(720), cs: 6, text: '12時', size: 7, h: 'left', fill: rowInfo.length ? LUNCH_COLOR : undefined, b: line('thin', 'thin') });
    cells.push({ r, c: NAME_R, cs: 4, b: line('medium', 'medium') });
    rows.push(12.75);
    r++;
  };
  header();

  for (const date of dates) {
    if (dates.length > 1 && date === all[3]) header();
    const doc = docs[monthOf(date)];
    const ids: (string | null)[] = staffRows(doc, names, date);
    const visits = doc?.visits.filter((v) => v.date === date) ?? [];
    const open = visits.filter((v) => !v.staffId && v.kind !== 'off' && (!v.fromStaffId || !ids.includes(v.fromStaffId)));
    if (open.length || (opt.showOpenRow && ids.length)) ids.push(null);
    while (ids.length < 2) ids.push(null);
    const top = r;
    ids.forEach((sid, i) => {
      const t: Line = i === 0 ? 'medium' : 'thin';
      const bt: Line = i === ids.length - 1 ? 'medium' : 'thin';
      const mine = sid ? visits.filter((v) => (v.staffId === sid || (!v.staffId && v.fromStaffId === sid)) && v.kind !== 'off') : i >= ids.length - 1 || !ids[i + 1] ? open : [];
      const isOpenRow = !sid && open.length > 0 && mine === open;
      const red = mine.some((v) => v.red);
      const label = sid ? names.staff[sid].short : isOpenRow || (opt.showOpenRow && i === ids.length - 1) ? '未定' : '';
      cells.push({ r, c: 3, cs: 4, text: label, size: 7, bold: true, h: 'center', color: red ? '#FF0000' : undefined, b: [t, 'thin', bt, 'thin'] });
      cells.push({ r, c: NAME_R, cs: 4, text: label, size: 7, bold: true, h: 'center', color: red ? '#FF0000' : undefined, b: [t, 'medium', bt, 'thin'] });

      const bands = sid && doc ? offBands(doc, names, sid, date) : [];
      const isOff = (a: number, b: number) => bands.some(([x, y]) => x < b && a < y);
      // 予定のあるマス。重なる予定は1つのマスに並べて書く
      const blocks: { start: number; end: number; items: Visit[] }[] = [];
      for (const v of [...mine].sort((a, b) => a.start - b.start)) {
        const s = Math.max(DAY_START, v.start);
        const e = Math.min(DAY_END, v.end);
        const c1 = timeToCol(s);
        const c2 = Math.max(c1 + 1, timeToCol(e) + (e < DAY_END && !TIME_COLS.includes(e) ? 1 : 0));
        const last = blocks[blocks.length - 1];
        if (last && last.end > c1) {
          last.items.push(v);
          last.end = Math.max(last.end, c2);
        } else blocks.push({ start: c1, end: c2, items: [v] });
      }
      const used = new Set<number>();
      for (const bl of blocks) {
        const v = bl.items[0];
        const text = bl.items.map((x) => visitText(x, names)).join('／');
        const lost = !v.staffId && !!v.fromStaffId;
        cells.push({
          r, c: bl.start, cs: bl.end - bl.start, text, visitId: v.id, bold: true,
          size: textSize(text, colToTime(bl.end) - colToTime(bl.start)),
          h: bl.end - bl.start > 6 ? 'left' : 'center',
          color: bl.items.some((x) => x.red) ? '#FF0000' : undefined,
          fill: lost ? KIND_COLOR.off : visitFill(v, names),
          b: [t, 'thin', bt, 'thin'],
        });
        for (let c = bl.start; c < bl.end; c++) used.add(c);
      }
      // 空きのマス。30分ごとに区切り、休みは青い帯にする
      const slots: [number, number, boolean][] = [...HALF_HOURS.map((x): [number, number, boolean] => [x, x + 30, false]), [720, 750, true], [750, 780, true]];
      const tint = sid ? names.staff[sid].tint : false;
      for (const [a, b, lunch] of slots) {
        let c = timeToCol(a);
        const stop = timeToCol(b);
        while (c < stop) {
          if (used.has(c)) {
            c++;
            continue;
          }
          const off = !lunch && isOff(colToTime(c), colToTime(c + 1));
          let e = c + 1;
          while (e < stop && !used.has(e) && (!lunch ? isOff(colToTime(e), colToTime(e + 1)) : false) === off) e++;
          const conf = lunch && a === 750 && doc?.conference.includes(date);
          if (!conf) cells.push({ r, c, cs: e - c, fill: lunch ? LUNCH_COLOR : off ? KIND_COLOR.off : tint ? TINT_COLOR : undefined, b: [t, c === stop || lunch ? 'thin' : e === stop ? 'dashed' : 'thin', bt, lunch || c === timeToCol(a) ? (a % 60 === 0 || lunch ? 'thin' : 'dashed') : 'thin'] });
          c = e;
        }
      }
      const count = mine.filter((v) => v.kind === 'visit' && v.staffId).length;
      cells.push({ r, c: COUNT_COL, text: sid ? count : '', formula: `COUNTA(${colName(FIRST)}${r}:${colName(LAST)}${r})`, size: 9, h: 'center' });
      rowInfo.push({ row: r, date, staffId: sid });
      rows.push(12.75);
      r++;
    });
    const n = r - top;
    cells.push({ r: top, c: 1, rs: n, text: dayOf(date), size: 6, h: 'center', b: ['medium', 'thin', 'medium', 'medium'] });
    cells.push({ r: top, c: 2, rs: n, text: WD[weekday(date)], size: 8, h: 'center', b: ['medium', 'thin', 'medium', 'thin'] });
    if (doc?.conference.includes(date)) {
      const c = timeToCol(750);
      // 12時台の後半に個別の予定があるときは、縦の帯を出さない
      if (!cells.some((x) => x.visitId && x.r >= top && x.c < c + 3 && x.c + (x.cs ?? 1) > c)) {
        cells.push({ r: top, c, rs: n, cs: 3, text: 'カンファレンス', vertical: true, size: 7, bold: true, h: 'center', fill: KIND_COLOR.office, b: ['medium', 'thin', 'medium', 'thin'] });
      }
    }
    const sum = visits.filter((v) => v.kind === 'visit' && v.staffId).length;
    cells.push({ r: top, c: TOTAL_COL, text: sum, formula: `SUM(${colName(COUNT_COL)}${top}:${colName(COUNT_COL)}${r - 1})`, size: 9, bold: true, h: 'center' });
  }
  return { name: `${jp(monday)} ～`, cols: COLS, rows, cells, orientation: dates.length > 1 ? 'portrait' : 'landscape', font: '游ゴシック', rowInfo, timeCols: { first: FIRST, last: LAST } };
}

const jp = (d: string) => `${Number(d.slice(5, 7))}月${dayOf(d)}日`;

/* ---------- 勤務表 ---------- */

export const ROSTER_FILL: Record<string, string> = { 有: '#BD78A4', '△': '#BD78A4', '▽': '#BD78A4', 会: '#AFA6D5', 健: '#F2C96F' };
export const ROSTER_SUNDAY = '#E3CBE6';
export const ROSTER_HOLIDAY_WORK = '#FEFBC3';

export function rosterTotals(row: Record<string, { plan: string }> | undefined, days: string[]) {
  const marks = days.map((d) => row?.[d]?.plan ?? '');
  const n = (m: string) => marks.filter((x) => x === m).length;
  return { work: n('○') + n('有') + n('△') + n('▽'), rest: n('－'), paid: n('有') + 0.5 * (n('△') + n('▽')) };
}

export interface KinmuSheet extends SheetModel {
  staffIds: string[];
  firstRow: number;
}

export function rosterStaff(doc: MonthDoc, names: Names) {
  return Object.keys(names.staff)
    .filter((id) => names.staff[id].inRoster !== false && doc.roster[id] && Object.keys(doc.roster[id]).length)
    .sort((a, b) => (names.staff[a].rosterSort || names.staff[a].sort) - (names.staff[b].rosterSort || names.staff[b].sort));
}

export function kinmuSheet(doc: MonthDoc, names: Names, holidays: Record<string, string>): KinmuSheet {
  const days = daysIn(doc.month);
  const ids = rosterStaff(doc, names);
  const cells: Cell[] = [];
  const rows = [24, 22, 27.75, 21];
  const D = 3;
  const lastDay = D + 30;
  const under: [Line, Line, Line, Line] = ['', '', 'medium', ''];
  for (let c = 13; c <= 24; c++) if (![15, 18, 20].includes(c) && !(c > 15 && c < 18) && c !== 19 && c !== 21 && c !== 22) cells.push({ r: 1, c, b: under });
  cells.push({ r: 1, c: 15, cs: 3, text: `${Number(doc.month.slice(0, 4))}年`, size: 16, bold: true, h: 'center', b: under });
  cells.push({ r: 1, c: 18, cs: 2, text: `${Number(doc.month.slice(5))}月`, size: 16, bold: true, h: 'center', b: under });
  cells.push({ r: 1, c: 20, cs: 3, text: '勤務表', size: 16, bold: true, h: 'center', b: under });
  cells.push({ r: 1, c: 29, cs: 4, text: '△AM休み', size: 11, h: 'center', b: under }, { r: 1, c: 33, cs: 4, text: '▽PM休み', size: 11, h: 'center', b: under });

  cells.push({ r: 3, c: 1, rs: 2, text: '氏\n名', size: 12, h: 'center', b: ['medium', 'thin', 'medium', 'medium'] }, { r: 3, c: 2, rs: 2, b: ['medium', 'thin', 'medium', 'thin'] });
  for (let i = 0; i < 31; i++) {
    const d = days[i];
    const right: Line = i === 30 ? 'medium' : 'thin';
    const fill = d && (weekday(d) === 0 || holidays[d]) ? ROSTER_SUNDAY : undefined;
    cells.push({ r: 3, c: D + i, text: d ? i + 1 : '', size: 11, h: 'center', fill, b: ['medium', right, 'thin', 'thin'] });
    cells.push({ r: 4, c: D + i, text: d ? WD[weekday(d)] : '', size: 12, h: 'center', fill, b: ['thin', right, 'medium', 'thin'] });
  }
  const restDays = days.filter((d) => weekday(d) === 0 || weekday(d) === 6 || holidays[d]).length;
  ['出勤\n日数', '休日\n日数', '有休\n日数'].forEach((text, i) => {
    const l: Line = i === 0 ? 'medium' : 'thin';
    const rr: Line = i === 2 ? 'medium' : 'thin';
    cells.push({ r: 3, c: lastDay + 1 + i, text, size: 8, h: 'center', b: ['medium', rr, 'thin', l] });
    cells.push({ r: 4, c: lastDay + 1 + i, text: i === 0 ? days.length - restDays : i === 1 ? restDays : '', size: 11, h: 'center', b: ['thin', rr, 'medium', l] });
  });
  const first = 5;
  ids.forEach((id, k) => {
    const r = first + k * 2;
    rows.push(20.25, 20.25);
    const short = Array.from(names.staff[id].short);
    cells.push({ r, c: 1, rs: 2, text: short.join('\n'), size: short.length <= 2 ? 12 : short.length === 3 ? 9 : 7, h: 'center', b: ['medium', 'thin', 'medium', 'medium'] });
    cells.push({ r, c: 2, text: '予定', size: 8, h: 'center', b: ['medium', 'thin', 'thin', 'thin'] }, { r: r + 1, c: 2, text: '実績', size: 8, h: 'center', b: ['thin', 'thin', 'medium', 'thin'] });
    for (let i = 0; i < 31; i++) {
      const d = days[i];
      const right: Line = i === 30 ? 'medium' : 'thin';
      const cell = d ? doc.roster[id]?.[d] : undefined;
      const sun = d && weekday(d) === 0;
      const rest = d && (sun || weekday(d) === 6 || holidays[d]);
      const plan = cell?.plan ?? '';
      const fill = ROSTER_FILL[plan] ?? (plan === '－' && cell?.strong ? ROSTER_FILL['有'] : plan === '○' && rest ? ROSTER_HOLIDAY_WORK : sun ? ROSTER_SUNDAY : undefined);
      const actual = cell?.actual ?? '';
      cells.push({ r, c: D + i, text: plan, size: 12, h: 'center', fill, b: ['medium', right, 'thin', 'thin'] });
      cells.push({ r: r + 1, c: D + i, text: actual, size: Array.from(actual).length > 1 ? 7 : 12, h: 'center', fill: ROSTER_FILL[actual] ?? (sun ? ROSTER_SUNDAY : undefined), b: ['thin', right, 'medium', 'thin'] });
    }
    const t = rosterTotals(doc.roster[id], days);
    const range = `C${r}:AG${r}`;
    const f = [
      `COUNTIF(${range},"○")+COUNTIF(${range},"有")+COUNTIF(${range},"△")+COUNTIF(${range},"▽")`,
      `COUNTIF(${range},"－")`,
      `COUNTIF(${range},"有")+0.5*(COUNTIF(${range},"△")+COUNTIF(${range},"▽"))`,
    ];
    [t.work, t.rest, t.paid].forEach((n, i) => {
      const l: Line = i === 0 ? 'medium' : 'thin';
      const rr: Line = i === 2 ? 'medium' : 'thin';
      cells.push({ r, c: lastDay + 1 + i, text: n, formula: f[i], size: 11, h: 'center', b: ['medium', rr, 'medium', l] }, { r: r + 1, c: lastDay + 1 + i, b: ['medium', rr, 'medium', l] });
    });
    cells.push({ r, c: 38, text: names.staff[id].license === 'Ns' ? 'Ns' : names.staff[id].license === 'OT' ? 'リハ' : (names.staff[id].job || 'その他').slice(0, 5), size: 9, h: 'center' });
  });
  const end = first + ids.length * 2 - 1;
  const foot = end + 1;
  rows.push(18.75, 18.75, 18.75);
  ['Ns', 'リハ', '合計'].forEach((text, i) => cells.push({ r: foot + i, c: 2, text, size: i === 2 ? 10 : 11, bold: true, h: 'center' }));
  days.forEach((d, i) => {
    const on = (lic: string) => ids.filter((id) => names.staff[id].license === lic && doc.roster[id]?.[d]?.plan === '○').length;
    const c = colName(D + i);
    const ns = on('Ns');
    const ot = on('OT');
    const cf = (x: string) => `COUNTIFS(${c}$${first}:${c}$${end},"○",$AL$${first}:$AL$${end},"${x}")`;
    cells.push({ r: foot, c: D + i, text: ns, formula: cf('Ns'), size: 12, bold: true, h: 'center' });
    cells.push({ r: foot + 1, c: D + i, text: ot, formula: cf('リハ'), size: 12, bold: true, h: 'center' });
    cells.push({ r: foot + 2, c: D + i, text: ns + ot, formula: `${c}${foot}+${c}${foot + 1}`, size: 12, bold: true, color: '#2F5597', h: 'center' });
  });
  return { name: `${Number(doc.month.slice(0, 4))}年${Number(doc.month.slice(5))}月`, cols: [3.25, ...Array(35).fill(3.75), 2, 7], rows, cells, orientation: 'landscape', font: '游ゴシック', extraCols: 2, staffIds: ids, firstRow: first };
}

/* ---------- SVG ---------- */

export interface Geometry {
  x: number[];
  y: number[];
  width: number;
  height: number;
}

export function geometry(m: SheetModel): Geometry {
  const x = [0];
  const cols = m.extraCols ? m.cols.slice(0, m.cols.length - m.extraCols) : m.cols;
  for (const w of cols) x.push(x[x.length - 1] + w * PX_PER_COL);
  const y = [0];
  for (const h of m.rows) y.push(y[y.length - 1] + h * PX_PER_PT);
  return { x, y, width: x[x.length - 1], height: y[y.length - 1] };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const STROKE: Record<string, string> = { thin: 'stroke-width=".7"', medium: 'stroke-width="1.8"', dashed: 'stroke-width=".6" stroke-dasharray="2.5 2"', dotted: 'stroke-width=".6" stroke-dasharray="1 1.6"' };
const RANK: Record<string, number> = { '': 0, dotted: 1, dashed: 2, thin: 3, medium: 4 };
export const SHEET_FONT = "'Yu Gothic','YuGothic','Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP',Meiryo,sans-serif";

/** 文字の幅の見積もり（全角=1、半角=0.55） */
const units = (s: string) => Array.from(s).reduce((n, ch) => n + (/[\x20-\x7e]/.test(ch) ? 0.55 : 1), 0);

export function sheetSvg(m: SheetModel, opt: { pad?: number; standalone?: boolean } = {}): string {
  const g = geometry(m);
  const pad = opt.pad ?? 0;
  const fills: string[] = [];
  const texts: string[] = [];
  const edges = new Map<string, { d: string; line: Line }>();
  const edge = (x1: number, y1: number, x2: number, y2: number, line: Line) => {
    if (!line) return;
    const d = `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const o = edges.get(d);
    if (!o || RANK[line] > RANK[o.line]) edges.set(d, { d, line });
  };
  for (const c of m.cells) {
    if (c.c > g.x.length - 1) continue;
    const x1 = g.x[c.c - 1];
    const x2 = g.x[Math.min(g.x.length - 1, c.c - 1 + (c.cs ?? 1))];
    const y1 = g.y[c.r - 1];
    const y2 = g.y[c.r - 1 + (c.rs ?? 1)];
    if (c.fill) fills.push(`<rect x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${(x2 - x1).toFixed(1)}" height="${(y2 - y1).toFixed(1)}" fill="${c.fill}"/>`);
    if (c.b) {
      edge(x1, y1, x2, y1, c.b[0]);
      edge(x2, y1, x2, y2, c.b[1]);
      edge(x1, y2, x2, y2, c.b[2]);
      edge(x1, y1, x1, y2, c.b[3]);
    }
    const text = c.text === undefined || c.text === '' ? '' : String(c.text);
    if (!text) continue;
    let size = (c.size ?? 11) * PX_PER_PT;
    const style = `fill="${c.color ?? '#1A1A1A'}"${c.bold ? ' font-weight="700"' : ''}`;
    const lines = c.vertical ? Array.from(text) : text.split('\n');
    if (lines.length > 1) {
      const step = Math.min(size * 1.25, (y2 - y1 - 2) / lines.length);
      size = Math.min(size, step);
      const top = (y1 + y2) / 2 - (step * (lines.length - 1)) / 2;
      lines.forEach((ln, i) => texts.push(`<text x="${((x1 + x2) / 2).toFixed(1)}" y="${(top + step * i + size * 0.36).toFixed(1)}" font-size="${size.toFixed(1)}" text-anchor="middle" ${style}>${esc(ln)}</text>`));
      continue;
    }
    const room = x2 - x1 - 2;
    const w = units(text) * size;
    if (w > room && c.b) size = Math.max(4, (size * room) / w);
    const anchor = c.h === 'left' ? 'start' : c.h === 'right' ? 'end' : 'middle';
    const tx = c.h === 'left' ? x1 + 1.5 : c.h === 'right' ? x2 - 1.5 : (x1 + x2) / 2;
    texts.push(`<text x="${tx.toFixed(1)}" y="${((y1 + y2) / 2 + size * 0.36).toFixed(1)}" font-size="${size.toFixed(1)}" text-anchor="${anchor}" ${style}>${esc(text)}</text>`);
  }
  const lines = [...edges.values()].sort((a, b) => RANK[a.line] - RANK[b.line]).map((e) => `<path d="${e.d}" stroke="#1A1A1A" ${STROKE[e.line]}/>`);
  const w = g.width + pad * 2;
  const h = g.height + pad * 2;
  const size = opt.standalone ? `width="${w.toFixed(0)}" height="${h.toFixed(0)}"` : 'width="100%"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w.toFixed(1)} ${h.toFixed(1)}" ${size} font-family="${SHEET_FONT}" role="img"><rect x="${-pad}" y="${-pad}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#fff"/>${fills.join('')}<g fill="none">${lines.join('')}</g>${texts.join('')}</svg>`;
}
