import JSZip from 'jszip';
import { nameKey } from './names';
import { DAY_END, DAY_START, LUNCH } from './engine';
import { addDays, weekday } from './time';
import type { VisitKind } from './types';

/** 今の行程表 Excel を読む。画面（ブラウザ）で動かし、読み取った結果だけをサーバーに送る */

export interface ImportItem {
  day: number;
  staff: string;
  start: number;
  end: number;
  text: string;
  kind: VisitKind;
  star: boolean;
  support: boolean;
  red: boolean;
  /** 青いマスの上に名前がある（担当が休みで、代わりが未定） */
  lost: boolean;
  color: string;
}

export interface ImportWeek {
  sheet: string;
  monday: string;
  rev: { n: number; date: string } | null;
  copy: boolean;
  /** 曜日ごとの職員の並び */
  rows: { day: number; staff: string; allOff: boolean }[];
  items: ImportItem[];
  conference: number[];
}

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
const colNum = (ref: string) => Array.from(ref.replace(/\d/g, '')).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const rowNum = (ref: string) => Number(ref.replace(/\D/g, ''));
const textOf = (xml: string) => unesc([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

const NOT_CLIENT = /書記|営業|事務所|会議|カンファ|委員会|打ち?合わ?せ|担会|面談|契約|病院|医院|研修|講習|健康診断|健診|タイヤ|掃除|獨協|栃リハ|ジョブタス|生活介護|💉|💊|↑|訪問なし/u;

function kindOf(text: string): VisitKind {
  if (/書記/.test(text)) return 'clerk';
  if (/事務所/.test(text)) return 'office';
  if (/研修|講習|健康診断|健診/.test(text)) return 'training';
  if (/営業/.test(text)) return 'sales';
  if (/会議|カンファ|委員会|合わ?せ|担会|面談|契約|病院|医院|獨協|栃リハ|ジョブタス/.test(text)) return 'meeting';
  return 'free';
}

type Fill = string;
const isBlue = (f: Fill) => f === '00B0F0';
const isGreen = (f: Fill) => ['00FF00', '17E707', '5EFE71', '69F370', '92D050', '00B050'].includes(f);
const isSupport = (f: Fill) => /^t8\/0\.8/.test(f);
const isPlain = (f: Fill) => f === '' || f === 'FFFFFF' || /^t0\//.test(f) || isSupport(f) || isBlue(f) || ['FFFF00', 'FF99FF'].includes(f);

/** このアプリから出した Excel の色を、今の行程表の色の書き方に読み替える */
const OWN: Record<string, Fill> = { D9D9D9: 't0/-0.15', DEEBF7: 't8/0.8' };

const OLD_GRID = Array.from({ length: 24 + 27 + 1 }, (_, i) => DAY_START + i * 10);
const NEW_GRID: number[] = [];
for (let t = DAY_START; t <= DAY_END; t += t >= 780 && t < 930 ? 5 : 10) NEW_GRID.push(t);

export interface Skipped { sheet: string; reason: string }
export interface ImportFile { weeks: ImportWeek[]; skipped: Skipped[] }

export const parseKouteihyo = async (buf: ArrayBuffer | Uint8Array, today: string) => (await readKouteihyo(buf, today)).weeks;

/** 行程表ではないファイルを選んだときに、何のファイルで、どうすればよいかを伝える */
function wrongFile(text: string): string {
  if (/出勤簿/.test(text)) return 'これは出勤簿のようです。ここでは使いません。行程表のExcelを選んでください';
  if (/使用届/.test(text)) return 'これは車の使用届のようです。使用届は、日々の予実記録からアプリが作るので読み込みません。行程表のExcelを選んでください';
  if (/勤務表/.test(text)) return 'これは勤務表のようです。勤務の印は、行程表から作られます。行程表のExcelを選んでください';
  return '行程表のシートが見つかりませんでした。7行目に「9時」「10時」と時刻が並んでいるExcelを選んでください';
}

export interface Book { sheets: { title: string; xml: string }[]; shared: string[]; xfs: { fill: string; red: boolean }[] }

/** Excelを開いて、シートの中身と色を取り出す */
export async function openBook(buf: ArrayBuffer | Uint8Array): Promise<Book> {
  const head = new Uint8Array(buf instanceof Uint8Array ? buf.slice(0, 2) : buf.slice(0, 2));
  if (head[0] === 0x1f && head[1] === 0x8b) throw new Error('これは控えのファイルのようです。「設定」の「控えのファイルから戻す」で読み込んでください');
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('古い形式のExcel（.xls）か、パスワード付きのExcelのようです。Excelで開き、パスワードなしの「.xlsx」で保存し直してください');
  const zip = await JSZip.loadAsync(buf).catch(() => { throw new Error('Excelとして読めませんでした。Excel（.xlsx）のファイルを選んでください'); });
  const read = async (p: string) => (await zip.file(p)?.async('string')) ?? '';
  const wb = await read('xl/workbook.xml');
  if (!wb) throw new Error('Excelとして読めませんでした。Excel（.xlsx）のファイルを選んでください');
  const rels = new Map([...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target') ?? '']));
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''));
  const styles = await read('xl/styles.xml');
  const block = (name: string) => new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(styles)?.[1] ?? '';
  const color = (tag: string | undefined) => {
    if (!tag) return '';
    const rgb = attr(tag, 'rgb');
    if (rgb) return rgb.slice(-6).toUpperCase();
    const th = attr(tag, 'theme');
    return th !== undefined ? `t${th}/${Number(attr(tag, 'tint') ?? 0).toFixed(2)}` : '';
  };
  const fills = [...block('fills').matchAll(/<fill\b[^>]*>([\s\S]*?)<\/fill>/g)].map((m) => (/patternType="solid"/.test(m[1]) ? OWN[color(/<fgColor\b[^>]*>/.exec(m[1])?.[0])] ?? color(/<fgColor\b[^>]*>/.exec(m[1])?.[0]) : ''));
  const fonts = [...block('fonts').matchAll(/<font\b[^>]*?(?:\/>|>([\s\S]*?)<\/font>)/g)].map((m) => color(/<color\b[^>]*>/.exec(m[1] ?? '')?.[0]));
  const xfs = [...block('cellXfs').matchAll(/<xf\b[^>]*>/g)].map((m) => ({ fill: fills[Number(attr(m[0], 'fillId') ?? 0)] ?? '', red: fonts[Number(attr(m[0], 'fontId') ?? 0)] === 'FF0000' }));

  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const target = rels.get(attr(m[0], 'r:id')) ?? '';
    sheets.push({ title: unesc(attr(m[0], 'name') ?? ''), xml: await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`) });
  }
  return { sheets, shared, xfs };
}

export async function readKouteihyo(buf: ArrayBuffer | Uint8Array, today: string): Promise<ImportFile> {
  const book = await openBook(buf);
  const { weeks, skipped } = weeksIn(book, today);
  if (!weeks.length) throw new Error(wrongFile(`${skipped.map((x) => x.sheet).join(' ')} ${book.shared.join(' ')}`.normalize('NFKC').replace(/\s/g, '')));
  return { weeks, skipped };
}

export function weeksIn({ sheets, shared, xfs }: Book, today: string): ImportFile {
  const weeks: ImportWeek[] = [];
  const skipped: Skipped[] = [];
  for (const { title, xml } of sheets) {
    const week = xml ? parseSheet(title, xml, shared, xfs, today) : 'シートの中身が空です';
    if (typeof week === 'string') skipped.push({ sheet: title.trim(), reason: week });
    else weeks.push(week);
  }
  return { weeks, skipped };
}

type Cells = Map<string, { v: string; fill: string; red: boolean }>;
/** 「行,列」で引けるマスの一覧 */
export function cellsOf(xml: string, shared: string[], xfs: Book['xfs']): Cells {
  const cells: Cells = new Map();
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = attr(m[1], 'r')!;
    const type = attr(m[1], 't');
    const raw = /<v>([\s\S]*?)<\/v>/.exec(m[2] ?? '')?.[1];
    const v = type === 's' ? (shared[Number(raw)] ?? '') : type === 'inlineStr' ? textOf(m[2] ?? '') : unesc(raw ?? '');
    cells.set(`${rowNum(ref)},${colNum(ref)}`, { v, ...(xfs[Number(attr(m[1], 's') ?? 0)] ?? { fill: '', red: false }) });
  }
  return cells;
}

function parseSheet(title: string, xml: string, shared: string[], xfs: { fill: string; red: boolean }[], today: string): ImportWeek | string {
  const cells = cellsOf(xml, shared, xfs);
  const at = (r: number, c: number) => cells.get(`${r},${c}`);
  const merges = [...xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/g)].map((m) => ({ r1: rowNum(m[1]), c1: colNum(m[1]), r2: rowNum(m[2]), c2: colNum(m[2]) }));
  const mergeAt = new Map(merges.map((x) => [`${x.r1},${x.c1}`, x]));

  let h13 = 0;
  let h14 = 0;
  for (let c = 7; c < 80; c++) {
    const v = at(7, c)?.v ?? '';
    if (v.startsWith('13時')) h13 = c;
    if (v.startsWith('14時')) h14 = c;
  }
  if (h13 !== 31 || !h14) return '時刻の並びが行程表と違います';
  const grid = h14 - h13 === 12 ? NEW_GRID : OLD_GRID;
  const lastCol = 7 + grid.length - 2;
  const time = (c: number) => grid[Math.min(grid.length - 1, Math.max(0, c - 7))];

  const days: { row: number; dom: number }[] = [];
  for (let r = 8; r < 75; r++) {
    const v = at(r, 1)?.v;
    if (v && /^\d+$/.test(v)) days.push({ row: r, dom: Number(v) });
  }
  if (days.length < 5) return '日にちの数字が入っていません';

  // 見出しの期間は直し忘れがあるので、シート名と日付の列を優先して月曜日を決める
  const header = [...Array(80).keys()].map((c) => at(1, c)?.v ?? '').join(' ').normalize('NFKC');
  const hy = /(\d{4})年/.exec(header);
  const near = hy ? Number(hy[1]) : Number(today.slice(0, 4));
  const tm = /(\d{1,2})月(\d{1,2})日/.exec(title.normalize('NFKC'));
  const hm2 = /年(\d{1,2})月(\d{1,2})日/.exec(header);
  let monday = '';
  for (const src of [tm, hm2]) {
    if (!src || monday) continue;
    for (const y of [near, near + 1, near - 1]) {
      const d = `${y}-${src[1].padStart(2, '0')}-${src[2].padStart(2, '0')}`;
      if (weekday(d) === 1 && Number(src[2]) === days[0].dom) {
        monday = d;
        break;
      }
    }
  }
  if (!monday) return 'シート名の日付と、表の日にちが合いません';

  const rm = /([①-⑳])\s*(\d{1,2})\/(\d{1,2})/.exec((at(1, 1)?.v ?? '').replace(/　/g, ' '));
  let rev: ImportWeek['rev'] = null;
  if (rm) {
    const mo = Number(rm[2]);
    const y = Number(monday.slice(0, 4)) + (mo - Number(monday.slice(5, 7)) > 6 ? -1 : mo - Number(monday.slice(5, 7)) < -6 ? 1 : 0);
    rev = { n: rm[1].charCodeAt(0) - 0x245f, date: `${y}-${rm[2].padStart(2, '0')}-${rm[3].padStart(2, '0')}` };
  }

  const week: ImportWeek = { sheet: title, monday, rev, copy: /\(\d+\)|正/.test(title), rows: [], items: [], conference: [] };
  for (let i = 0; i < days.length && i < 6; i++) {
    const stop = i + 1 < days.length ? days[i + 1].row : days[i].row + 6;
    for (let r = days[i].row; r < stop; r++) {
      if (/^カンファレンス/.test(at(r, 28)?.v ?? '')) week.conference.push(i);
      const staff = (at(r, 3)?.v ?? '').trim();
      if (!staff) continue;
      const blue: boolean[] = [];
      const green: boolean[] = [];
      for (let c = 7; c <= lastCol; ) {
        const mg = mergeAt.get(`${r},${c}`);
        const end = Math.min(lastCol, mg ? mg.c2 : c);
        const x = at(r, c) ?? { v: '', fill: '', red: false };
        for (let k = c; k <= end; k++) {
          blue[k] = isBlue(x.fill);
          green[k] = isGreen(x.fill) && !x.v.trim();
        }
        const text = x.v.replace(/[　\s]+$/g, '').replace(/^[　\s]+/g, '');
        if (text && !/^カンファレンス$/.test(text) && !(mg && mg.r2 > mg.r1)) {
          const star = /[★☆]/.test(text);
          const name = text.replace(/[★☆]/g, '');
          const other = NOT_CLIENT.test(name) || !isPlain(x.fill);
          const single = !mg;
          const start = time(c);
          week.items.push({
            day: i, staff, start, end: single ? Math.max(start + 30, time(end + 1)) : time(end + 1), text: name,
            kind: other ? kindOf(name) : 'visit', star, support: isSupport(x.fill), red: x.red, lost: isBlue(x.fill),
            color: /^[0-9A-F]{6}$/.test(x.fill) && !isBlue(x.fill) && x.fill !== 'FFFFFF' ? `#${x.fill}` : '',
          });
        }
        c = end + 1;
      }
      const bands = runs(blue, 7, lastCol, time);
      const free: number[] = [];
      for (let c = 7; c <= lastCol; c++) {
        const t = time(c);
        if (!blue[c] && !(t >= LUNCH[0] && t < LUNCH[1])) free.push(c);
      }
      const allOff = free.length === 0;
      week.rows.push({ day: i, staff, allOff });
      if (!allOff) {
        for (const [a, b] of bands) if (b - a >= 20) week.items.push({ day: i, staff, start: a, end: b, text: '', kind: 'off', star: false, support: false, red: false, lost: false, color: '' });
      }
      for (const [a, b] of runs(green, 7, lastCol, time)) week.items.push({ day: i, staff, start: a, end: b, text: '', kind: 'other', star: false, support: false, red: false, lost: false, color: '' });
    }
  }
  return week;
}

function runs(flag: boolean[], from: number, to: number, time: (c: number) => number): [number, number][] {
  const out: [number, number][] = [];
  for (let c = from; c <= to; c++) {
    if (!flag[c]) continue;
    let e = c;
    while (e + 1 <= to && flag[e + 1]) e++;
    out.push([time(c), time(e + 1)]);
    c = e;
  }
  return out;
}

export const importDates = (w: ImportWeek) => Array.from({ length: 6 }, (_, i) => addDays(w.monday, i));
export const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);
