'use client';
import { Fragment, useMemo } from 'react';
import { DAY_END, DAY_START, LUNCH } from '@/lib/engine';
import { loadLevel, loadRows, type LoadRow } from '@/lib/month';
import { WD, dayOf, hm, md, mdw, monthOf, weekday } from '@/lib/time';
import type { MonthDoc, Names, Visit } from '@/lib/types';

export const LOAD_WORDS = ['なし', 'ゆとり', 'ふつう', '多め', '多すぎるかも'];

export const LoadLegend = ({ busy }: { busy: number }) => (
  <div className="legend">1日の件数：{[1, 2, 3, 4].map((l) => <span key={l}><i className={`load l${l}`} />{LOAD_WORDS[l]}{l === 4 && `（${busy}件以上）`}</span>)}<span><i className="load off" />お休み</span></div>
);

/** 職員×日の件数を、濃さで見せる。日を押すとその日へ移る */
export function LoadGrid({ rows, dates, busy, holidays, day, only, tiny, changed, onDay, onStaff }: { rows: LoadRow[]; dates: string[]; busy: number; holidays: Record<string, string>; day?: string[]; only?: string | null; tiny?: boolean; changed?: Set<string>; onDay?: (d: string, staffId?: string) => void; onStaff?: (id: string | null) => void }) {
  const now = new Set(day);
  const cls = (d: string) => `${weekday(d) === 0 || holidays[d] ? 'sun' : weekday(d) === 6 ? 'sat' : ''}${now.has(d) ? ' now' : ''}`;
  return (
    <div className={`loadgrid${tiny ? ' tiny' : ''}`} role={tiny ? 'img' : 'group'} aria-label={tiny ? `いちばん多い日で${Math.max(0, ...rows.flatMap((r) => Object.values(r.counts)))}件` : '職員ごと、日ごとの件数'} style={{ gridTemplateColumns: tiny ? `repeat(${dates.length}, minmax(0, 1fr))` : `68px repeat(${dates.length}, minmax(15px, 1fr)) 30px` }}>
      {!tiny && <><span />{dates.map((d) => <button key={d} type="button" className={`h ${cls(d)}`} title={`${mdw(d)}${holidays[d] ? ` ${holidays[d]}` : ''}`} onClick={() => onDay?.(d)}>{dayOf(d)}<small>{WD[weekday(d)]}</small></button>)}<span className="h">計</span></>}
      {rows.map((r) => (
        <Fragment key={r.id}>
          {!tiny && <button type="button" className="name" aria-pressed={only === r.id} disabled={!onStaff} onClick={() => onStaff?.(only === r.id ? null : r.id)}><i className="dot" style={{ background: r.color }} />{r.name}</button>}
          {dates.map((d) => {
            const n = r.counts[d] ?? 0;
            const c = `load ${n ? `l${loadLevel(n, busy)}` : r.off.has(d) ? 'off' : ''}${only && only !== r.id ? ' dim' : ''}${now.has(d) ? ' now' : ''}${changed?.has(`${d}/${r.id}`) ? ' chgd' : ''}`;
            if (tiny) return <i key={d} className={c} />;
            const t = `${mdw(d)} ${r.name}さん ${n ? `${n}件・${LOAD_WORDS[loadLevel(n, busy)]}` : r.off.has(d) ? 'お休み' : '訪問なし'}${changed?.has(`${d}/${r.id}`) ? '・変更あり' : ''}`;
            return <button key={d} type="button" className={c} title={t} aria-label={t} onClick={() => onDay?.(d, r.id)}>{n || ''}</button>;
          })}
          {!tiny && <span className="sum num">{r.total}</span>}
        </Fragment>
      ))}
    </div>
  );
}

const X0 = DAY_START;
const X1 = DAY_END + 30;
const at = (m: number) => ((Math.min(X1, Math.max(X0, m)) - X0) / (X1 - X0)) * 100;

/** 職員ごとの時間の表。1日なら名前つき、1週間なら日ごとの細い帯で見せる */
export function TimeTable({ docs, names, dates, busy, only, changed, holidays, onDay, onStaff }: { docs: Record<string, MonthDoc>; names: Names; dates: string[]; busy: number; only: string | null; changed: Set<string>; holidays: Record<string, string>; onDay: (d: string) => void; onStaff: (id: string | null) => void }) {
  const one = dates.length === 1;
  const { rows, visits } = useMemo(() => {
    const list = dates.flatMap((d) => docs[monthOf(d)]?.visits.filter((v) => v.date === d && v.kind !== 'off' && v.kind !== 'free') ?? []);
    const by = new Map<string, Visit[]>();
    for (const v of list) by.set(`${v.date}/${v.staffId ?? ''}`, [...(by.get(`${v.date}/${v.staffId ?? ''}`) ?? []), v]);
    const merged = new Map<string, LoadRow>();
    for (const m of new Set(dates.map(monthOf))) for (const r of docs[m] ? loadRows(docs[m], names, dates) : []) {
      const o = merged.get(r.id);
      merged.set(r.id, o ? { ...o, counts: { ...o.counts, ...r.counts }, off: new Set([...o.off, ...r.off]), total: o.total + r.total } : r);
    }
    const out = [...merged.values()].sort((a, b) => (names.staff[a.id]?.sort ?? 0) - (names.staff[b.id]?.sort ?? 0));
    if (list.some((v) => !v.staffId)) out.push({ id: '', name: '担当がまだ', color: '#a3260b', counts: {}, off: new Set(), total: list.filter((v) => !v.staffId).length });
    return { rows: out, visits: by };
  }, [docs, names, dates]);
  const hours = Array.from({ length: Math.floor((X1 - X0) / 60) + 1 }, (_, i) => X0 + i * 60);
  return (
    <div className="ttbox">
      <div className={`tt${one ? ' one' : ''}`} style={{ gridTemplateColumns: `84px repeat(${dates.length}, minmax(${one ? 520 : 84}px, 1fr))` }}>
        <span />
        {dates.map((d) => one ? <div key={d} className="hours">{hours.map((h) => <span key={h} style={{ left: `${at(h)}%` }}>{h / 60}</span>)}</div>
          : <button key={d} type="button" className={`h ${weekday(d) === 0 || holidays[d] ? 'sun' : weekday(d) === 6 ? 'sat' : ''}`} onClick={() => onDay(d)}>{md(d)}（{WD[weekday(d)]}）</button>)}
        {rows.map((r) => (
          <Fragment key={r.id}>
            <button type="button" className="name" aria-pressed={only === r.id && !!r.id} disabled={!r.id} onClick={() => onStaff(only === r.id ? null : r.id)}><i className="dot" style={{ background: r.color }} />{r.name}</button>
            {dates.map((d) => {
              const list = (visits.get(`${d}/${r.id}`) ?? []).sort((a, b) => a.start - b.start);
              const n = list.filter((v) => v.kind === 'visit').length;
              const l = r.id ? loadLevel(n, busy) : 0;
              // 時間が重なる予定は、上下の段に分けて両方見えるようにする
              const ends: number[] = [];
              const lane = list.map((v) => { let i = ends.findIndex((e) => e <= v.start); if (i < 0) i = ends.length; ends[i] = v.end; return i; });
              const lanes = Math.max(1, ends.length);
              return (
                <div key={d} className={`cell${only && only !== r.id ? ' dim' : ''}${!n && r.off.has(d) ? ' off' : ''}`} style={one ? { minHeight: Math.max(46, lanes * 42 + 6) } : undefined}>
                  <div className="time">
                  <i className="lunch" style={{ left: `${at(LUNCH[0])}%`, width: `${at(LUNCH[1]) - at(LUNCH[0])}%` }} />
                  {list.map((v, i) => {
                    const label = v.kind === 'visit' ? `${names.clients[v.clientId ?? '']?.name ?? ''}様` : v.title || '予定';
                    const t = `${mdw(v.date)} ${hm(v.start)}〜${hm(v.end)} ${label}　${r.name}${changed.has(v.id) ? '（変更）' : ''}`;
                    return <span key={v.id} className={`bar${v.kind === 'visit' ? '' : ' other'}${changed.has(v.id) ? ' chgd' : ''}`} title={t} style={{ left: `${at(v.start)}%`, width: `calc(${Math.max(1, at(v.end) - at(v.start))}% - 2px)`, top: one ? 3 + lane[i] * 42 : `calc(${(lane[i] / lanes) * 100}% + 2px)`, height: one ? 38 : `calc(${100 / lanes}% - 4px)`, ...(v.kind === 'visit' ? { borderLeftColor: r.color, ['--c' as string]: r.color } : {}) }}>{one && <><b>{v.kind === 'visit' ? label.replace(/[\s　]|様$/g, '') : label}</b><small className="num">{hm(v.start)}</small></>}</span>;
                  })}
                  </div>
                  {!n && !list.length && r.off.has(d) && <em>お休み</em>}
                  {n > 0 && r.id && <b className={`load cnt l${l}`} title={LOAD_WORDS[l]}>{n}</b>}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
