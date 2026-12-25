'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon, Seg, call, useBusy, useSay } from '@/components/ui';
import { KIND_COLOR, LUNCH_COLOR } from '@/lib/defaults';
import { autoFill, dayCount, moveOps, ruleVisits, warningsFor, type Warning } from '@/lib/engine';
import { buildOp, clientsWithoutVisits, loadLevel, loadRows, monthClients, proposeMonth, type MonthPlan } from '@/lib/month';
import { WD, addDays, dayOf, daysIn, jpDate, monthOf, mondayOf, weekDates, weekday } from '@/lib/time';
import type { Visit } from '@/lib/types';
import { KinmuView } from './Kinmu';
import { Koutei, type Slot } from './Koutei';
import { LoadGrid, LoadLegend } from './Load';
import { useEditMonth, useStore } from './store';
import { NewVisit, VisitPanel } from './VisitPanel';
import { Warnings } from './Warnings';

/** ④ 休みの希望を入れ、案から選び、行程表で手直しする */
export function MakeStep({ day, setDay, focus }: { day: string; setDay: (d: string) => void; focus?: string | null }) {
  const s = useStore();
  const editMonth = useEditMonth();
  const say = useSay();
  const { ctx, month } = s;
  const doc = ctx.docs[month];
  const [tab, setTab] = useState<'rest' | 'plan' | 'fix'>(doc.prep ? 'rest' : 'fix');
  const published = !!s.rows[month]?.publishedVersion;
  const lacking = useMemo(() => clientsWithoutVisits(ctx, month), [ctx, month]);
  const pick = (p: MonthPlan) => {
    editMonth([buildOp(p.doc)], month);
    setTab('fix');
    say(`「${p.title}」の案で表を作りました。気になる所だけ直してください`);
  };
  const tabs: [typeof tab, string][] = [['rest', '1. お休みの希望'], ...(published ? [] : [['plan', '2. 案から選ぶ'] as [typeof tab, string]]), ['fix', published ? '2. 手直し' : '3. 手直し']];
  return (
    <div className="col">
      <div className="row"><div className="seg" role="group" aria-label="シフト表づくりの順番">{tabs.map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} disabled={k === 'fix' && !!doc.prep} onClick={() => setTab(k)}>{t}</button>)}</div>
        <span className="mut">{tab === 'rest' ? 'お休みの希望を先に入れると、その日を避けた案ができます。なければ次へ進んでください。' : tab === 'plan' ? '3つの案から1つ選びます。選んだあとで、自由に直せます。' : '濃い色の日と「気になるところ」を見ながら、必要な所だけ直します。'}</span></div>
      {tab === 'rest' && <>
        <section className="card"><KinmuView doc={doc} names={s.names} holidays={s.holidays} onEdit={s.edit} /></section>
        <div><button type="button" className="btn" onClick={() => setTab(published ? 'fix' : 'plan')}>{published ? '手直しへ' : '案を見る'}<Icon n="right" size={18} /></button></div>
      </>}
      {tab === 'plan' && !published && <Plans onPick={pick} />}
      {tab === 'fix' && !doc.prep && <>
        {lacking.length > 0 && <div className="card row"><span className="mark">!</span><p className="grow"><strong>予定がまだない利用者様が{lacking.length}名います。</strong>　{lacking.slice(0, 5).map((c) => c.name).join('・')}{lacking.length > 5 && ' ほか'}</p>
          <button type="button" className="btn sub" onClick={() => { s.edit(lacking.flatMap((c) => ruleVisits(c, month).map((visit) => ({ t: 'put' as const, visit })))); say('名簿の条件から予定を入れました。担当を決めてください'); }}>名簿の条件から予定を入れる</button></div>}
        <FixStep focus={focus} day={day} setDay={setDay} holidays={s.holidays} />
      </>}
    </div>
  );
}

function Plans({ onPick }: { onPick: (p: MonthPlan) => void }) {
  const s = useStore();
  const { ctx, month, names } = s;
  const doc = ctx.docs[month];
  const [plans, setPlans] = useState<MonthPlan[] | null>(null);
  const [busy, run] = useBusy();
  const [sure, setSure] = useState(false);
  // 案づくりは少し時間がかかるので、先に「考えています」を出す
  useEffect(() => {
    setPlans(null);
    const id = setTimeout(() => setPlans(proposeMonth(ctx, month)), 30);
    return () => clearTimeout(id);
  }, [ctx, month]);
  const dates = useMemo(() => daysIn(month), [month]);
  const rest = monthClients(ctx, month).filter((c) => !doc.compat[c.id]).length;
  if (!plans) return <div className="card row" role="status"><img src="/flower.png" alt="" width={44} className="think" /><strong>案を考えています…</strong></div>;
  const n = ctx.settings.busyCount;
  const ahead = (ctx.ahead ?? []).filter((i) => (i.was && monthOf(i.was.date) === month) || (i.set.date && monthOf(i.set.date) === month));
  const fixed = ahead.filter((i) => i.state === 'fixed').length;
  return (
    <>
      {ahead.length > 0 && <p className="pill info" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>「先の予定」で入れた{ahead.length}件（確定{fixed}件）は、どの案にも入っています。{ahead.length > fixed && '確定でないものは、あとで「気になるところ」に出ます。'}</p>}
      {rest > 0 && <p className="pill warn" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>相性の確認がまだの方が{rest}名います。2つ目と3つ目の案は、相性が ○ と分かっている人にだけ替えます。</p>}
      {!doc.prep && <p className="pill warn" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>案を選び直すと、今までの手直しは新しい案に置きかわります。「元に戻す」で戻せます。</p>}
      <div className="plans">
        {plans.map((p) => (
          <section key={p.key} className="card plan">
            <h3>{p.title}</h3><p className="mut">{p.lead}</p>
            <LoadGrid tiny rows={loadRows(p.doc, names, dates)} dates={dates} busy={n} holidays={s.holidays} />
            <ul className="grow facts">
              <li><span>いちばん多い日</span><b>{p.max}件</b></li>
              <li><span>{n}件以上になる日</span><b>のべ{p.busyDays}日</b></li>
              <li><span>担当がまだの予定</span><b>{p.open}件</b></li>
              <li><span>いつも同じ人だけのお宅</span><b>{p.single}名</b></li>
              <li><span>担当を替えた訪問</span><b>{p.key === 'same' ? 'なし' : `${p.moved}件`}</b></li>
            </ul>
            <button type="button" className="btn" onClick={() => onPick(p)}>この案を使う</button>
          </section>
        ))}
      </div>
      <LoadLegend busy={n} />
      <details><summary className="mut" style={{ cursor: 'pointer', minHeight: 36 }}>この月を最初からやり直す</summary>
        <div className="row"><label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />①〜④で入れた内容を消す（名簿は残ります）</label>
          <button type="button" className="btn danger" disabled={!sure || busy} onClick={() => void run(async () => { await s.flush(); await call('/api/admin/month', { action: 'drop', month }); await s.reload(); }, '最初に戻しました')}>やり直す</button></div></details>
    </>
  );
}

function FixStep({ day, setDay, holidays, focus }: { focus?: string | null; day: string; setDay: (d: string) => void; holidays: Record<string, string> }) {
  const s = useStore();
  const say = useSay();
  const { ctx, names, month } = s;
  const [view, setView] = useState<'week' | 'day'>('week');
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [more, setMore] = useState(false);
  const [big, setBig] = useState(false);
  const busy = ctx.settings.busyCount;
  const dates = useMemo(() => daysIn(month), [month]);
  const rows = useMemo(() => loadRows(ctx.docs[month], names, dates), [ctx.docs, month, names, dates]);
  const load = useCallback((date: string, staffId: string) => {
    const n = dayCount(ctx, staffId, date);
    return { n, level: loadLevel(n, busy) };
  }, [ctx, busy]);
  const monday = mondayOf(day);
  const week = weekDates(monday);
  const shownDay = weekday(day) === 0 ? week[5] : day;
  const from = view === 'day' ? shownDay : week[0];
  const to = view === 'day' ? shownDay : week[5];
  const days = useMemo(() => (view === 'day' ? [shownDay] : undefined), [view, shownDay]);
  const warns = useMemo(() => [...new Set([from, to].map(monthOf))].flatMap((m) => warningsFor(ctx, m, { from, to })), [ctx, from, to]);
  const marks = useMemo(() => {
    const m = new Map<string, 'red' | 'yellow'>();
    for (const w of warns) if (w.level !== 'info' && w.type !== 'open') for (const id of w.visitIds) if (m.get(id) !== 'red') m.set(id, w.level as 'red' | 'yellow');
    return m;
  }, [warns]);
  const visit = sel ? Object.values(ctx.docs).flatMap((d) => d.visits).find((v) => v.id === sel) : undefined;
  const step = view === 'day' ? 1 : 7;
  const choose = (v: Visit) => { setSlot(null); setSel(v.id); };
  const jump = (w: Warning) => {
    if (w.date) setDay(w.date);
    const v = w.visitIds[0];
    if (v) { setSlot(null); setSel(v); }
  };
  const fill = () => {
    const r = autoFill(ctx, month);
    if (r.ops.length) s.edit(r.ops);
    say(r.filled ? `${r.filled}件に仮の担当を入れました${r.left ? `。残り${r.left}件は人が見つかりません` : ''}` : r.left ? '入れる人が見つかりませんでした' : '担当がまだの訪問はありません');
  };
  const move = (v: Visit, t: Slot) => {
    if (!ctx.docs[monthOf(t.date)]) return say('その月の表はまだありません', true);
    s.edit(moveOps(v, { ...v, date: t.date, start: t.start, end: t.start + (v.end - v.start), staffId: t.staffId, fromStaffId: null }));
    choose(v);
  };
  return (
    <div className="split">
      <div className="col grow">
      <section className="card">
        <div className="row" style={{ marginBottom: 8 }}><h2 className="grow">忙しさのようす</h2><LoadLegend busy={busy} /></div>
        <LoadGrid rows={rows} dates={dates} busy={busy} holidays={holidays} day={view === 'day' ? [shownDay] : week} onDay={setDay} />
        <p className="mut" style={{ marginTop: 6 }}>色が濃いほど件数が多い日です。マスを押すと、下の行程表がその週に変わります。</p>
      </section>
      <section className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button type="button" className="btn icon" aria-label={view === 'day' ? '前の日' : '前の週'} onClick={() => setDay(addDays(view === 'day' ? shownDay : monday, -step - (view === 'day' && weekday(shownDay) === 1 ? 1 : 0)))}><Icon n="left" /></button>
          <strong style={{ fontSize: 18 }}>{view === 'day' ? jpDate(shownDay) : `${jpDate(week[0])}〜 ${dayOf(week[5])}日（${WD[6]}）`}</strong>
          <button type="button" className="btn icon" aria-label={view === 'day' ? '次の日' : '次の週'} onClick={() => setDay(addDays(view === 'day' ? shownDay : monday, step + (view === 'day' && weekday(shownDay) === 6 ? 1 : 0)))}><Icon n="right" /></button>
          <div className="grow" />
          <button type="button" className="btn sub" onClick={fill}>仮の担当を入れる</button>
          <Seg label="表示" value={view} onChange={setView} options={[['week', '1週間'], ['day', '1日']]} />
          <Seg label="表の大きさ" value={big ? 'big' : 'fit'} onChange={(v) => setBig(v === 'big')} options={[['fit', '全体'], ['big', '大きく']]} />
        </div>
        <Koutei docs={ctx.docs} names={names} monday={monday} days={days} minWidth={big ? 1280 : 760} selected={sel} marks={marks} load={load} onSelect={choose} onEmpty={(x) => { setSel(null); setSlot(x); }} onMove={move} />
        <div className="legend" style={{ marginTop: 12 }}>
          {[[KIND_COLOR.visit, '訪問'], [KIND_COLOR.off, 'お休み'], [KIND_COLOR.office, '事務所・会議'], [KIND_COLOR.clerk, '書記'], [LUNCH_COLOR, '昼休み']].map(([c, t]) => <span key={t}><i style={{ background: c }} />{t}</span>)}
          <span><i style={{ border: '2px solid var(--err)' }} />担当がまだ</span><span>★ 2人目</span><span><b style={{ color: 'red' }}>赤字</b>変わった所</span>
        </div>
        <p className="mut" style={{ marginTop: 6 }}>つかんで別の人の行へ動かすと、担当が替わります。空いているマスを押すと、予定を追加できます。右の数字は、その日の件数です。</p>
      </section>
      </div>
      <aside>
        {visit ? <VisitPanel key={visit.id} visit={visit} onClose={() => setSel(null)} onDate={setDay} /> : slot ? <NewVisit slot={slot} onClose={() => setSlot(null)} onDone={choose} /> : null}
        <section className="card">
          <h2 style={{ fontSize: 18 }}>気になるところ</h2>
          <Warnings list={more ? warns : warns.slice(0, 8)} onPick={jump} />
          {warns.length > 8 && <button type="button" className="btn quiet" onClick={() => setMore(!more)}>{more ? '少なくする' : `ほか${warns.length - 8}件も見る`}</button>}
        </section>
      </aside>
    </div>
  );
}
