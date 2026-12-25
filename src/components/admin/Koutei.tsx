'use client';
import { useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { DAY_END, DAY_START } from '@/lib/engine';
import { COUNT_COL, TIME_COLS, colToTime, geometry, kouteiSheet, sheetSvg, timeToCol, type KouteiSheet } from '@/lib/sheet';
import { hm, monthOf } from '@/lib/time';
import type { MonthDoc, Names, Visit } from '@/lib/types';

export interface Slot { date: string; staffId: string | null; start: number }

interface Props {
  docs: Record<string, MonthDoc>;
  names: Names;
  monday: string;
  days?: string[];
  selected?: string | null;
  marks?: Map<string, 'red' | 'yellow'>;
  /** 予定に重ねる小さな札（先の予定の、確かさや取りやめ） */
  badge?: (v: Visit) => { text: string; cls: string } | null;
  minWidth?: number;
  /** 右の件数に付ける、忙しさの色 */
  load?: (date: string, staffId: string) => { n: number; level: number };
  onSelect?: (v: Visit) => void;
  onEmpty?: (s: Slot) => void;
  onMove?: (v: Visit, to: Slot) => void;
}

const pct = (n: number, all: number) => `${(n / all) * 100}%`;

/** 行程表。Excel と同じ絵の上に、つかんで動かせる透明なマスを重ねる */
export function Koutei({ docs, names, monday, days, selected, marks, badge, minWidth = 980, load, onSelect, onEmpty, onMove }: Props) {
  const m: KouteiSheet = useMemo(() => kouteiSheet(docs, names, monday, { days, showOpenRow: !!onMove }), [docs, names, monday, days, onMove]);
  const g = useMemo(() => geometry(m), [m]);
  const svg = useMemo(() => sheetSvg(m), [m]);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ v: Visit; x: number; y: number; grab: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<(Slot & { end: number; row: number }) | null>(null);

  const hits = useMemo(() => {
    const out: { v: Visit; row: number; lane: number; lanes: number; name: string }[] = [];
    for (const info of m.rowInfo) {
      const doc = docs[monthOf(info.date)];
      if (!doc) continue;
      const rowIds = m.rowInfo.filter((r) => r.date === info.date).map((r) => r.staffId);
      const lastEmpty = m.rowInfo.filter((r) => r.date === info.date && !r.staffId).pop();
      const list = doc.visits.filter((v) => v.date === info.date && v.kind !== 'off' && (info.staffId ? v.staffId === info.staffId || (!v.staffId && v.fromStaffId === info.staffId) : info === lastEmpty && !v.staffId && !rowIds.includes(v.fromStaffId ?? '-')));
      for (const v of list) {
        const same = list.filter((o) => o.start < v.end && v.start < o.end).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
        const who = info.staffId ? names.staff[info.staffId]?.short : '未定';
        out.push({ v, row: info.row, lane: same.indexOf(v), lanes: same.length, name: `${who} ${hm(v.start)} ${v.clientId ? names.clients[v.clientId]?.name : v.title ?? ''}` });
      }
    }
    return out;
  }, [m, docs, names]);

  const at = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((cx - r.left) / r.width) * g.width, y: ((cy - r.top) / r.height) * g.height };
  };
  const timeAt = (x: number) => {
    let c = 1;
    while (c < g.x.length - 1 && g.x[c] <= x) c++;
    return c < 7 ? DAY_START : c > 6 + TIME_COLS.length ? DAY_END : colToTime(c);
  };
  const rowAt = (y: number) => m.rowInfo.find((r) => y >= g.y[r.row - 1] && y < g.y[r.row]);

  const down = (e: PE, v: Visit) => {
    if (e.button) return;
    const p = at(e.clientX, e.clientY);
    drag.current = { v, x: e.clientX, y: e.clientY, grab: timeAt(p.x) - v.start, moved: false };
    if (onMove) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const slotFor = (e: PE) => {
    const d = drag.current!;
    const p = at(e.clientX, e.clientY);
    const row = rowAt(p.y);
    if (!row) return null;
    const len = d.v.end - d.v.start;
    // 上下に動かすだけなら時刻は変えない
    const raw = Math.abs(e.clientX - d.x) < 8 ? d.v.start : Math.round((timeAt(p.x) - d.grab) / 10) * 10;
    const start = Math.max(DAY_START, Math.min(DAY_END - len, raw));
    return { date: row.date, staffId: row.staffId, start, end: start + len, row: row.row };
  };
  const move = (e: PE) => {
    const d = drag.current;
    if (!d || !onMove) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.moved = true;
    setGhost(slotFor(e));
  };
  const up = (e: PE) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (!d) return;
    if (!d.moved) {
      onSelect?.(d.v);
      return;
    }
    drag.current = d;
    const s = slotFor(e);
    drag.current = null;
    if (s && (s.date !== d.v.date || s.start !== d.v.start || s.staffId !== (d.v.staffId ?? null))) onMove?.(d.v, s);
  };
  const rect = (row: number, start: number, end: number, lane = 0, lanes = 1) => {
    const x1 = g.x[timeToCol(Math.max(DAY_START, start)) - 1];
    const x2 = g.x[Math.max(timeToCol(Math.max(DAY_START, start)) + 1, timeToCol(Math.min(DAY_END, end))) - 1];
    const y1 = g.y[row - 1];
    const h = (g.y[row] - y1) / lanes;
    return { left: pct(x1, g.width), top: pct(y1 + h * lane, g.height), width: pct(x2 - x1, g.width), height: pct(h, g.height) };
  };

  const tag = (v: Visit) => {
    const b = badge?.(v);
    return b && <i className={`bdg ${b.cls}`}>{b.text}</i>;
  };
  return (
    <div className="sheetbox">
      <div className="sheet" ref={box} style={{ minWidth }}>
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        {onEmpty && m.rowInfo.filter((r) => docs[monthOf(r.date)]).map((r) => (
          <button key={r.row} type="button" tabIndex={-1} aria-hidden className="rowhit" style={{ top: pct(g.y[r.row - 1], g.height), height: pct(g.y[r.row] - g.y[r.row - 1], g.height) }}
            onClick={(e) => onEmpty({ date: r.date, staffId: r.staffId, start: Math.min(DAY_END - 30, Math.floor(timeAt(at(e.clientX, e.clientY).x) / 30) * 30) })} />
        ))}
        {load && m.rowInfo.filter((r) => r.staffId && docs[monthOf(r.date)]).map((r) => {
          const { n, level } = load(r.date, r.staffId!);
          return n > 0 && <b key={`n${r.row}`} className={`load rowload l${level}`} style={{ left: pct(g.x[COUNT_COL - 1], g.width), width: pct(g.x[COUNT_COL] - g.x[COUNT_COL - 1], g.width), top: pct(g.y[r.row - 1], g.height), height: pct(g.y[r.row] - g.y[r.row - 1], g.height) }}>{n}</b>;
        })}
        {onSelect && hits.map((h) => (
          <button key={h.v.id} type="button" title={h.name} aria-label={h.name} aria-pressed={selected === h.v.id}
            className={`hit${selected === h.v.id ? ' sel' : ''}${h.v.staffId ? '' : ' open'}${marks?.has(h.v.id) ? ` warned${marks.get(h.v.id) === 'yellow' ? ' y' : ''}` : ''}`}
            style={rect(h.row, h.v.start, h.v.end, h.lane, h.lanes)}
            onPointerDown={(e) => down(e, h.v)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setGhost(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(h.v); } }}>{tag(h.v)}</button>
        ))}
        {ghost && <div className="ghost" style={rect(ghost.row, ghost.start, ghost.end)}><span>{ghost.staffId ? names.staff[ghost.staffId]?.short : '未定'}　{hm(ghost.start)}</span></div>}
      </div>
    </div>
  );
}
