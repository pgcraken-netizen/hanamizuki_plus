import { hm, md, mdw, maru } from './time';
import type { Change, Names } from './types';

/** LINE に貼る文面。利用者様の名前は入れない */
export function lineText(changes: Change[], names: Names, reason: string, url: string, rev: { n: number } | null, stamp = ''): string {
  const visible = changes.filter((c) => c.type !== 'roster');
  const dates = [...new Set(changes.flatMap((c) => (c.before && c.before.date !== c.date ? [c.before.date, c.date] : [c.date])))].sort();
  const span = dates.length === 0 ? '' : dates.length <= 3 ? dates.map(mdw).join('・') : `${mdw(dates[0])}〜${mdw(dates[dates.length - 1])}`;
  const by = new Map<string, string[]>();
  const add = (id: string | null | undefined, text: string) => {
    const k = id ? (names.staff[id]?.short ?? '') : '担当がまだ';
    by.set(k, [...(by.get(k) ?? []), text]);
  };
  const many = dates.length > 1;
  const at = (x: { date: string; start: number }) => `${many ? `${md(x.date)} ` : ''}${hm(x.start)}`;
  for (const c of visible) {
    const { before: b, after: a } = c;
    if (!b && a) add(a.staffId, `${at(a)} の予定が追加`);
    else if (b && !a) add(b.staffId, `${at(b)} の予定がなくなりました`);
    else if (a && b) {
      const moved = a.date !== b.date || a.start !== b.start || a.end !== b.end;
      if (a.staffId === b.staffId) {
        if (moved) add(a.staffId, a.start === b.start && a.date === b.date ? `${at(a)} の予定の長さが変更` : `${at(b)} の予定が ${a.date !== b.date ? `${md(a.date)} ` : ''}${hm(a.start)} に変更`);
        else add(a.staffId, `${at(a)} の予定の内容が変更`);
      } else {
        if (b.staffId) add(b.staffId, `${at(b)} の予定がなくなりました`);
        add(a.staffId, a.staffId ? `${at(a)} の予定が追加` : `${at(a)} の予定を調整中です`);
      }
    }
  }
  const lines = [...by].map(([who, list]) => `・${who}：${list.slice(0, 6).join('、')}${list.length > 6 ? ` ほか${list.length - 6}件` : ''}`);
  return [
    `【花みずき＋ シフト更新】${span}${rev ? ` ${maru(rev.n)}` : ''}`.trim(),
    ...(stamp ? [stamp] : []),
    reason.trim() || 'シフトを更新しました。',
    ...lines,
    '変化点はこちら（赤字の所です）',
    url,
  ].join('\n');
}

export function firstPublishText(month: string, url: string, stamp = '') {
  return [`【花みずき＋】${Number(month.slice(5, 7))}月のシフトができました`, ...(stamp ? [stamp] : []), 'こちらから見られます。', url].join('\n');
}
