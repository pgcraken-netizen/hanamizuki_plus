import type { Holiday } from './types';

/** 内閣府の「国民の祝日」CSV（Shift_JIS）を読む */
export function parseHolidayCsv(buf: ArrayBuffer): Holiday[] {
  const text = new TextDecoder('shift_jis').decode(buf);
  const out: Holiday[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2}),(.+)$/.exec(line.trim());
    if (m) out.push({ date: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, name: m[4] });
  }
  return out;
}

export const holidayMap = (list: Holiday[]) => Object.fromEntries(list.map((h) => [h.date, h.name])) as Record<string, string>;
