'use client';
import { useRouter } from 'next/navigation';
import './ahead.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AddPlan, BulkPlan, PlanPanel, StateSeg } from '@/components/admin/AheadPanel';
import { Koutei, type Slot } from '@/components/admin/Koutei';
import { useStore } from '@/components/admin/store';
import { Warnings } from '@/components/admin/Warnings';
import { Icon, Loading, Seg, call, errText, useBusy, useSay } from '@/components/ui';
import { AHEAD_MONTHS, STATE_WORD, aheadText, editPlanned, isBuilt, lookAhead, reverseEdit, traceDocs, type Edit, type Planned } from '@/lib/ahead';
import { KIND_LABEL } from '@/lib/defaults';
import { warningsFor, type Ctx } from '@/lib/engine';
import { WD, addDays, addMonths, dayOf, daysIn, hm, jpDate, jpMonth, mdw, monthOf, mondayOf, weekDates, weekday } from '@/lib/time';
import type { Ahead, AheadState, MonthDoc, Visit } from '@/lib/types';

const FILL = { unchecked: '#ececec', tentative: '#ffe39a', fixed: '#bfe3cd' } as const;
const GONE = '#f3d9d3';
const STATES = ['unchecked', 'tentative', 'fixed'] as const;
type Show = AheadState | 'gone' | 'edited' | '';

export default function Page() {
  const s = useStore();
  const { flush, setAhead, saveAhead } = s;
  const say = useSay();
  const router = useRouter();
  const [busy, run] = useBusy();
  const [docs, setDocs] = useState<Record<string, MonthDoc> | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [date, setDate] = useState('');
  const [staffId, setStaffId] = useState('');
  const [clientId, setClientId] = useState('');
  const [show, setShow] = useState<Show>('');
  const [sel, setSel] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [back, setBack] = useState<Edit[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        await flush();
        const r = await call<{ docs: Record<string, MonthDoc>; ahead: Ahead[] }>('/api/admin/ahead');
        setAhead(r.ahead);
        setDocs(r.docs);
        // これから作る、いちばん近い月から見せる
        let m = monthOf(s.today);
        while (isBuilt(r.docs[m]) && m < addMonths(monthOf(s.today), AHEAD_MONTHS)) m = addMonths(m, 1);
        setDate(m === monthOf(s.today) ? s.today : `${m}-01`);
      } catch (e) {
        setError(errText(e));
      }
    })();
  }, [flush, setAhead, s.today]);

  const end = addMonths(monthOf(s.today), AHEAD_MONTHS);
  const ctx = useMemo<Ctx | null>(() => docs && { ...s.ctx, docs }, [s.ctx, docs]);
  // その日だけの変更が、もう作った月に入っているときだけ、写しをつくり直す
  const pastKey = useMemo(() => JSON.stringify(s.ahead.filter((i) => i.once && docs && [i.was?.date, i.set.date].some((d) => d && isBuilt(docs[monthOf(d)])))), [s.ahead, docs]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const traced = useMemo(() => (ctx ? traceDocs(ctx, end) : {}), [docs, s.staff, s.clients, s.holidays, pastKey, end]);
  const all = useMemo(() => {
    if (!ctx || !docs) return [];
    const out: Planned[] = [];
    for (let m = monthOf(s.today); m <= end; m = addMonths(m, 1)) if (!isBuilt(docs[m])) out.push(...lookAhead(ctx, traced, m));
    return out;
  }, [ctx, docs, traced, s.today, end]);

  const month = date ? monthOf(date) : '';
  const monday = date ? mondayOf(date) : '';
  const day = date && weekday(date) === 0 ? addDays(date, -1) : date;
  const dates = useMemo(() => (!date ? [] : view === 'month' ? daysIn(month) : view === 'week' ? weekDates(monday) : [day]), [view, month, monday, day, date]);
  const inView = useMemo(() => {
    const want = new Set(dates);
    return all.filter((p) => want.has(p.v.date) && (!staffId || p.v.staffId === staffId || (staffId === '-' && !p.v.staffId)) && (!clientId || p.v.clientId === clientId));
  }, [all, dates, staffId, clientId]);
  const fits = useCallback((p: Planned) => !show || (show === 'gone' ? !!p.gone : show === 'edited' ? !!aheadText(p, s.names) : !p.gone && p.state === show), [show, s.names]);
  const shown = useMemo(() => inView.filter(fits), [inView, fits]);
  const count = { unchecked: 0, tentative: 0, fixed: 0, gone: 0, edited: 0 };
  for (const p of inView) {
    if (p.gone) count.gone++;
    else count[p.state]++;
    if (aheadText(p, s.names)) count.edited++;
  }

  const names = s.names;
  const label = useCallback((v: Visit) => (v.kind === 'visit' ? `${names.clients[v.clientId ?? '']?.name ?? ''}様` : v.title || KIND_LABEL[v.kind]), [names]);
  const byId = useMemo(() => new Map(all.map((p) => [p.v.id, p])), [all]);
  // 行程表に出す形。作ってある月は、その表をそのまま見せる
  const sheet = useMemo(() => {
    const out: Record<string, MonthDoc> = {};
    for (const m of new Set(dates.map(monthOf))) {
      if (!docs) continue;
      if (isBuilt(docs[m])) out[m] = docs[m];
      else if (traced[m]) out[m] = { ...traced[m], roster: (docs[m] as MonthDoc | undefined)?.roster ?? traced[m].roster, visits: all.filter((p) => monthOf(p.v.date) === m && fits(p) && (!staffId || p.v.staffId === staffId || (staffId === '-' && !p.v.staffId)) && (!clientId || p.v.clientId === clientId)).map((p) => ({ ...p.v, color: p.gone ? GONE : FILL[p.state], support: undefined })) };
    }
    return out;
  }, [docs, traced, all, dates, fits, staffId, clientId]);
  const warns = useMemo(() => {
    if (!ctx || view === 'month') return [];
    const live: Ctx = { ...ctx, docs: Object.fromEntries(Object.entries(sheet).filter(([m]) => docs && !isBuilt(docs[m])).map(([m, d]) => [m, { ...d, visits: all.filter((p) => !p.gone && monthOf(p.v.date) === m).map((p) => p.v) }])) };
    return Object.keys(live.docs).flatMap((m) => warningsFor(live, m, { from: dates[0], to: dates[dates.length - 1] })).filter((w) => ['overlap', 'off', 'open'].includes(w.type));
  }, [ctx, view, sheet, docs, all, dates]);
  const marks = useMemo(() => new Map(warns.filter((w) => w.type !== 'open').flatMap((w) => w.visitIds.map((id) => [id, 'red'] as const))), [warns]);
  const badge = useCallback((v: Visit) => {
    const p = byId.get(v.id);
    return !p ? null : p.gone ? { text: '取', cls: 'gone' } : p.state === 'unchecked' ? null : { text: p.state === 'fixed' ? '確' : '仮', cls: p.state };
  }, [byId]);

  if (error) return <div className="card col"><h2>うまく開けませんでした</h2><p>{error}</p><div><button type="button" className="btn" onClick={() => location.reload()}>もう一度開く</button></div></div>;
  if (!docs || !date) return <Loading text="先の予定をまとめています" />;

  const apply = (e: Edit, ok: string) => run(async () => {
    const undo = reverseEdit(s.ahead, e);
    await saveAhead(e);
    setBack((b) => [...b.slice(-29), undo]);
  }, ok);
  const undo = () => {
    const last = back[back.length - 1];
    if (!last) return;
    setBack((b) => b.slice(0, -1));
    void run(() => saveAhead(last), '元に戻しました');
  };
  const go = (d: string) => {
    if (!d) return;
    const m = monthOf(d);
    if (m < monthOf(s.today) || m > end) return say(`${jpMonth(monthOf(s.today))}から${jpMonth(end)}まで入れられます`, true);
    setDate(d);
  };
  const move = (n: number) => go(view === 'month' ? `${addMonths(month, n)}-01` : addDays(view === 'week' ? monday : day, n * (view === 'week' ? 7 : weekday(day) === (n > 0 ? 6 : 1) ? 2 : 1)));
  const made = isBuilt(docs[month]);
  const locked = [...new Set(dates.map(monthOf))].filter((m) => isBuilt(docs[m]));
  const picked = sel ? byId.get(sel) : undefined;
  const choose = (v: Visit) => {
    if (!byId.has(v.id)) return say(`${Number(monthOf(v.date).slice(5))}月はもうシフトを作ってあります。「毎月のシフト」で直してください`, true);
    setSlot(null);
    setSel(v.id);
  };
  const open = (x: Slot) => {
    if (isBuilt(docs[monthOf(x.date)])) return say(`${Number(monthOf(x.date).slice(5))}月はもうシフトを作ってあります。「毎月のシフト」で直してください`, true);
    setSel(null);
    setSlot(x);
  };
  const drag = (v: Visit, t: Slot) => {
    const p = byId.get(v.id);
    if (!p) return choose(v);
    if (isBuilt(docs[monthOf(t.date)])) return open(t);
    const days = Math.round((Date.parse(t.date) - Date.parse(v.date)) / 86400000);
    const e = editPlanned([p], { days, start: t.start, state: p.state === 'unchecked' ? 'tentative' : p.state, ...(t.staffId !== v.staffId ? { to: { staffId: t.staffId } } : {}) }, true);
    void apply(e, 'この日だけ動かしました');
    setSlot(null);
    setSel(e.put[0]?.id ?? null);
  };
  const toMonth = (m: string) => {
    s.setMonth(m);
    router.push('/admin');
  };
  const edits = shown.filter((p) => aheadText(p, names));
  const chips: [Show, string][] = [...STATES.map((k): [Show, string] => [k, STATE_WORD[k]]), ['gone', '取りやめ'], ['edited', '変えた所']];

  return (
    <>
      <div className="row">
        <h1>先の予定</h1><div className="grow" />
        <button type="button" className="btn sub" disabled={!back.length || busy} onClick={undo}><Icon n="undo" size={18} />元に戻す</button>
        <button type="button" className="btn" onClick={() => open({ date: made ? all[0]?.v.date ?? date : date, staffId: staffId && staffId !== '-' ? staffId : null, start: 540 })}><Icon n="plus" size={18} />予定を足す</button>
      </div>
      <p className="mut">今のシフトを写した「いつもの予定」が、{jpMonth(end)}まで入っています。変わる所だけ入れてください。ここで決めた内容は、その月のシフトを作るときに入ります。それまで従業員の画面には出ません。</p>
      <section className="card col" style={{ gap: 12 }}>
        <div className="row">
          <Seg label="見る期間" value={view} onChange={setView} options={[['month', '月'], ['week', '週'], ['day', '日']]} />
          <button type="button" className="btn icon" aria-label="前へ" onClick={() => move(-1)}><Icon n="left" /></button>
          <strong style={{ fontSize: 19, minWidth: 150, textAlign: 'center' }}>{view === 'month' ? jpMonth(month) : view === 'week' ? `${jpDate(dates[0])}〜${dayOf(dates[5])}日` : jpDate(day)}</strong>
          <button type="button" className="btn icon" aria-label="次へ" onClick={() => move(1)}><Icon n="right" /></button>
          <div className="grow" />
          <select aria-label="利用者様でしぼる" value={clientId} style={{ width: 190 }} onChange={(e) => setClientId(e.target.value)}><option value="">利用者様 全員</option>{s.clients.map((c) => <option key={c.id} value={c.id}>{c.name}様</option>)}</select>
          <select aria-label="職員でしぼる" value={staffId} style={{ width: 160 }} onChange={(e) => setStaffId(e.target.value)}><option value="">職員 全員</option><option value="-">担当がまだ</option>{s.staff.map((x) => <option key={x.id} value={x.id}>{x.short}さん</option>)}</select>
        </div>
        <div className="row" role="group" aria-label="確かさでしぼる">
          {chips.map(([k, t]) => <button key={k} type="button" className={`stchip ${k}`} aria-pressed={show === k} onClick={() => setShow(show === k ? '' : k)}><i />{t}<b className="num">{count[k as keyof typeof count]}件</b></button>)}
        </div>
        {locked.map((m) => <div key={m} className="notice"><Icon n="cal" /><span className="grow">{jpMonth(m)}は、もうシフトを作ってあります。{view === 'month' ? 'この月の変更は' : 'その日の変更は'}「毎月のシフト」で入れてください。</span><button type="button" className="btn sub slim" onClick={() => toMonth(m)}>{Number(m.slice(5))}月のシフトへ</button></div>)}
      </section>
      <div className="split">
        <section className="card grow">
          {view === 'month' ? (
            <div className="calbox"><div className="cal">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <span key={d} className={`h${d === 0 ? ' sun' : d === 6 ? ' sat' : ''}`}>{WD[d]}</span>)}
              {Array.from({ length: (weekday(`${month}-01`) + 6) % 7 }, (_, i) => <span key={`b${i}`} />)}
              {daysIn(month).map((d) => {
                const list = made ? [] : shown.filter((p) => p.v.date === d);
                const n = made ? docs[month].visits.filter((v) => v.date === d && v.kind === 'visit' && (!clientId || v.clientId === clientId) && (!staffId || (v.staffId ?? '-') === staffId)).length : 0;
                const chosen = !!(staffId || clientId || show);
                const chip = chosen ? list : list.filter((p) => aheadText(p, names));
                const max = chosen ? 8 : 3;
                return (
                  <div key={d} className={`c${d === s.today ? ' today' : ''}`}>
                    <button type="button" className="dh" aria-label={`${jpDate(d)}を開く`} onClick={() => { setDate(d); setView('day'); }}><b className={weekday(d) === 0 || s.holidays[d] ? 'sun' : weekday(d) === 6 ? 'sat' : ''}>{dayOf(d)}</b><small>{s.holidays[d] ?? ''}</small><span className="num">{made ? (n ? `${n}件` : '') : list.length ? `${list.filter((p) => !p.gone).length}件` : ''}</span></button>
                    {list.length > 0 && <div className="mix" title={STATES.map((k) => `${STATE_WORD[k]}${list.filter((p) => !p.gone && p.state === k).length}件`).join('・')}>{STATES.map((k) => { const q = list.filter((p) => !p.gone && p.state === k).length; return q > 0 && <i key={k} className={k} style={{ flex: q }} />; })}</div>}
                    {chip.slice(0, max).map((p) => <button key={p.v.id} type="button" className={`pc ${p.gone ? 'gone' : p.state}`} aria-pressed={sel === p.v.id} title={`${STATE_WORD[p.state]}　${aheadText(p, names)}`} onClick={() => choose(p.v)}><b className="num">{hm(p.v.start)}</b> {p.gone ? <s>{label(p.v)}</s> : label(p.v)}{clientId && <small> {p.v.staffId ? names.staff[p.v.staffId]?.short : '未定'}</small>}</button>)}
                    {chip.length > max && <button type="button" className="more" onClick={() => { setDate(d); setView('day'); }}>ほか{chip.length - max}件</button>}
                  </div>
                );
              })}
            </div></div>
          ) : (
            <>
              <Koutei docs={sheet} names={names} monday={mondayOf(day)} days={view === 'day' ? [day] : undefined} minWidth={view === 'day' ? 760 : 820} selected={sel} marks={marks} badge={badge} onSelect={choose} onEmpty={open} onMove={drag} />
              <p className="mut" style={{ marginTop: 8 }}>つかんで動かすと、その日だけ変わります。空いているマスを押すと、予定を足せます。</p>
            </>
          )}
        </section>
        <aside>
          {picked ? <PlanPanel key={picked.v.id} p={picked} all={all} label={label(picked.v)} busy={busy} built={(m) => isBuilt(docs[m])} last={daysIn(end).pop()!} onEdit={(e, ok) => void apply(e, ok).then((done) => { if (done) setSel(e.put.find((x) => x.id === sel)?.id ?? e.put[0]?.id ?? null); })} onClose={() => setSel(null)} />
            : slot ? <AddPlan key={`${slot.date}${slot.staffId}${slot.start}`} slot={slot} clientId={clientId} busy={busy} built={(m) => isBuilt(docs[m])} last={daysIn(end).pop()!} onAdd={(put) => void apply({ put, del: [] }, `予定を${put.length}件足しました`).then((ok) => { if (ok) { setSlot(null); setSel(put[0].id); go(put[0].set.date!); } })} onClose={() => setSlot(null)} />
            : !made && <BulkPlan key={`${view}${dates[0]}${staffId}${clientId}${show}`} list={shown} period={view === 'month' ? `${Number(month.slice(5))}月` : view === 'week' ? 'この週' : 'この日'} busy={busy} onEdit={(e, ok) => void apply(e, ok)} />}
          {warns.length > 0 && <section className="card"><h2 style={{ fontSize: 18 }}>気になるところ</h2><Warnings list={warns.slice(0, 8)} onPick={(w) => { const p = byId.get(w.visitIds[0]); if (p) choose(p.v); }} />{warns.length > 8 && <p className="mut">ほか{warns.length - 8}件</p>}</section>}
          {edits.length > 0 && <section className="card"><h2 style={{ fontSize: 18 }}>この期間に変えた所　{edits.length}件</h2>
            <ul className="edits">{edits.slice(0, 40).map((p) => <li key={p.v.id}><button type="button" onClick={() => choose(p.v)}><StateSeg.Tag p={p} /><span><b className="num">{mdw(p.v.date)} {hm(p.v.start)}</b> {label(p.v)}<br /><small>{aheadText(p, names)}{p.lost && '・もとの予定が見つかりません'}{p.item?.memo && `（${p.item.memo}）`}</small></span></button></li>)}</ul></section>}
        </aside>
      </div>
    </>
  );
}
