'use client';
import { useMemo, useState } from 'react';
import { geometry, kinmuSheet, sheetSvg } from '@/lib/sheet';
import { daysIn, mdw } from '@/lib/time';
import type { MonthDoc, Names, Op, RosterCell } from '@/lib/types';

type Brush = { key: string; label: string; actual?: boolean; plan?: string; strong?: boolean };
const BRUSHES: Brush[] = [
  { key: 'on', label: '○ 出勤', plan: '○' }, { key: 'off', label: '－ 休み', plan: '－' }, { key: 'strong', label: '－ 休み（濃いピンク）', plan: '－', strong: true },
  { key: 'paid', label: '有 有休', plan: '有' }, { key: 'am', label: '△ 午前休み', plan: '△' }, { key: 'pm', label: '▽ 午後休み', plan: '▽' }, { key: 'free', label: '自由に書く' },
];
const ACTUAL: Brush[] = [{ key: 'kai', label: '会', actual: true, plan: '会' }, { key: 'ken', label: '健', actual: true, plan: '健' }, { key: 'afree', label: '自由に書く', actual: true }, { key: 'clear', label: '消す', actual: true, plan: '' }];

export function KinmuView({ doc, names, holidays, onEdit }: { doc: MonthDoc; names: Names; holidays: Record<string, string>; onEdit?: (ops: Op[]) => void }) {
  const m = useMemo(() => kinmuSheet(doc, names, holidays), [doc, names, holidays]);
  const g = useMemo(() => geometry(m), [m]);
  const svg = useMemo(() => sheetSvg(m), [m]);
  const [key, setKey] = useState('off');
  const [text, setText] = useState('');
  const brush = [...BRUSHES, ...ACTUAL].find((b) => b.key === key)!;
  const free = brush.plan === undefined;
  const days = daysIn(doc.month);

  const apply = (staffId: string, date: string) => {
    const old: RosterCell = doc.roster[staffId]?.[date] ?? { plan: '' };
    const mark = (free ? text.trim() : brush.plan!).slice(0, 6);
    let cell: RosterCell;
    if (brush.actual) cell = { ...old, actual: mark || undefined };
    else {
      cell = { ...old, plan: mark };
      delete cell.strong;
      if (brush.strong) cell.strong = true;
    }
    if (JSON.stringify(cell) !== JSON.stringify(old)) onEdit?.([{ t: 'roster', staffId, date, cell }]);
  };

  return (
    <div className="col">
      {onEdit && (
        <div className="col tight">
          <p>入れる印を選んでから、表のマスを押してください。お休みにすると、行程表が青い帯になり、その日の訪問は「担当がまだ」に変わります。</p>
          {([['予定', BRUSHES], ['実績', ACTUAL]] as const).map(([t, list]) => (
            <div className="row" key={t} style={{ gap: 6 }}><strong style={{ width: 40 }}>{t}</strong>{list.map((b) => <button key={b.key} type="button" className={`btn${key === b.key ? '' : ' sub'}`} aria-pressed={key === b.key} style={{ padding: '4px 14px' }} onClick={() => setKey(b.key)}>{b.label}</button>)}</div>
          ))}
          {free && <label className="f" style={{ maxWidth: 280 }}>書く言葉（6文字まで）<input type="text" maxLength={6} value={text} onChange={(e) => setText(e.target.value)} /></label>}
        </div>
      )}
      <div className="sheetbox">
        <div className="sheet" style={{ minWidth: 900 }}>
          <div dangerouslySetInnerHTML={{ __html: svg }} />
          {onEdit && m.staffIds.flatMap((id, k) => days.map((d, i) => {
            const r = m.firstRow - 1 + k * 2 + (brush.actual ? 1 : 0);
            const name = `${names.staff[id].short} ${mdw(d)} ${doc.roster[id]?.[d]?.plan ?? ''}`;
            return <button key={id + d} type="button" className="hit" style={{ cursor: 'pointer', left: `${(g.x[2 + i] / g.width) * 100}%`, width: `${((g.x[3 + i] - g.x[2 + i]) / g.width) * 100}%`, top: `${(g.y[r] / g.height) * 100}%`, height: `${((g.y[r + 1] - g.y[r]) / g.height) * 100}%`, touchAction: 'auto' }} title={name} aria-label={name} disabled={free && !text.trim()} onClick={() => apply(id, d)} />;
          }))}
        </div>
      </div>
    </div>
  );
}
