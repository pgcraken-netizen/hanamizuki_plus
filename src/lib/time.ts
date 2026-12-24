export const WD = ['日', '月', '火', '水', '木', '金', '土'];

const pad = (n: number) => String(n).padStart(2, '0');

/** 日付はすべて 'YYYY-MM-DD' の文字で扱い、時差の影響を受けないよう UTC で計算する */
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * 86400000));
export const weekday = (s: string) => toDate(s).getUTCDay();
export const monthOf = (s: string) => s.slice(0, 7);
export const dayOf = (s: string) => Number(s.slice(8, 10));
export const mondayOf = (s: string) => addDays(s, -((weekday(s) + 6) % 7));

export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export function daysIn(month: string): string[] {
  const out: string[] = [];
  for (let d = `${month}-01`; monthOf(d) === month; d = addDays(d, 1)) out.push(d);
  return out;
}

/** その月にかかる週の月曜日 */
export function mondaysIn(month: string): string[] {
  const out: string[] = [];
  const days = daysIn(month);
  for (let m = mondayOf(days[0]); m <= days[days.length - 1]; m = addDays(m, 7)) out.push(m);
  return out;
}

export const weekDates = (monday: string) => Array.from({ length: 6 }, (_, i) => addDays(monday, i));

/** 日本の今日 */
export function todayJst(now = new Date()) {
  return iso(new Date(now.getTime() + 9 * 3600000));
}

export const hm = (min: number) => `${Math.floor(min / 60)}:${pad(min % 60)}`;

export function parseHm(s: string): number | null {
  const m = /^(\d{1,2}):?(\d{2})?$/.exec(s.trim().replace('：', ':'));
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2] ?? 0);
  return v >= 0 && v < 1440 ? v : null;
}

export const md = (s: string) => `${Number(s.slice(5, 7))}/${dayOf(s)}`;
export const mdw = (s: string) => `${md(s)}(${WD[weekday(s)]})`;
export const jpDate = (s: string) => `${Number(s.slice(5, 7))}月${dayOf(s)}日（${WD[weekday(s)]}）`;
export const jpMonth = (m: string) => `${Number(m.slice(0, 4))}年${Number(m.slice(5, 7))}月`;

export function stampJst(isoText: string | null | undefined) {
  if (!isoText) return '';
  const d = new Date(new Date(isoText).getTime() + 9 * 3600000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}:${pad(d.getUTCMinutes())}`;
}

export const maru = (n: number) => (n <= 0 ? '' : n <= 20 ? String.fromCharCode(0x245f + n) : n <= 35 ? String.fromCharCode(0x3251 + n - 21) : `(${n})`);
