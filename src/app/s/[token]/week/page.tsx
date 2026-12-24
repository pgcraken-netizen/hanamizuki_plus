'use client';
import { useMemo, useState } from 'react';
import { KinmuView } from '@/components/admin/Kinmu';
import { Koutei } from '@/components/admin/Koutei';
import { UpdateStamp, useStaff } from '@/components/staff';
import { Icon, Seg } from '@/components/ui';
import { hm, addDays, addMonths, dayOf, jpDate, jpMonth, mondayOf, monthOf, weekDates, weekday, mdw } from '@/lib/time';

export default function Page() {
  const { view, date, setDate, me } = useStaff();
  const [mode, setMode] = useState<'week' | 'day' | 'month'>('week');
  const monday = mondayOf(date);
  const week = weekDates(monday);
  const day = weekday(date) === 0 ? week[5] : date;
  const days = useMemo(() => (mode === 'day' ? [day] : undefined), [mode, day]);
  const doc = view.docs[monthOf(mode === 'month' ? date : day)];
  const has = mode === 'month' ? !!doc : week.some((d) => view.docs[monthOf(d)]);
  const move = (n: number) => setDate(mode === 'month' ? `${addMonths(monthOf(date), n)}-01` : mode === 'week' ? addDays(monday, 7 * n) : addDays(day, n * (n > 0 ? (weekday(day) === 6 ? 2 : 1) : weekday(day) === 1 ? 2 : 1)));
  const inWeek = view.updates.flatMap((u) => u.changes).filter((c) => c.type !== 'roster' && [c.before?.date, c.after?.date].some((d) => d && (mode === 'day' ? d === day : week.includes(d))));
  const who = (id?: string | null) => (id ? `${view.names.staff[id]?.short ?? ''}` : 'まだ');
  const name = (x?: { clientId?: string | null; title?: string } | null) => (x?.clientId ? `${view.names.clients[x.clientId]?.name ?? ''}様` : (x?.title ?? '予定'));
  const word = { week: ['前の週', '次の週'], day: ['前の日', '次の日'], month: ['前の月', '次の月'] }[mode];
  return (
    <main className="staff wide">
      <div className="row" style={{ justifyContent: 'center' }}><Seg label="表示" value={mode} onChange={setMode} options={[['week', '1週間'], ['day', '1日'], ['month', '勤務表']]} /></div>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <button type="button" className="btn icon" aria-label={word[0]} onClick={() => move(-1)}><Icon n="left" /></button>
        <strong style={{ fontSize: 17, textAlign: 'center' }}>{mode === 'month' ? jpMonth(monthOf(date)) : mode === 'day' ? jpDate(day) : `${jpDate(week[0])}〜${dayOf(week[5])}日`}</strong>
        <button type="button" className="btn icon" aria-label={word[1]} onClick={() => move(1)}><Icon n="right" /></button>
      </div>
      {!has ? <section className="card row"><img src="/flower.png" alt="" width={48} /><p className="grow">このシフトは、まだ出ていません。</p></section> : <>
        <UpdateStamp view={view} date={mode === 'month' ? date : day} />
        {mode === 'month' ? <KinmuView doc={doc!} names={view.names} holidays={view.holidays} /> : <Koutei docs={view.docs} names={view.names} monday={monday} days={days} minWidth={mode === 'day' ? 820 : 900} />}
        <p className="mut">横に動かせます。二本の指で広げると大きくなります。{mode !== 'month' && '赤字は変わった所です。'}</p>
        {mode !== 'month' && inWeek.length > 0 && <section className="card col tight"><h2>変わった所</h2>{inWeek.slice(0, 40).map((c, i) => {
          const { before: b, after: a } = c;
          const mine = me && (a?.staffId === me || b?.staffId === me);
          return <p key={i} className="small" style={mine ? { fontWeight: 700 } : undefined}>{mdw((b ?? a)!.date)} {hm((b ?? a)!.start)} {name(a ?? b)}：{!b ? `追加（${who(a!.staffId)}）` : !a ? 'なくなりました' : [a.date !== b.date || a.start !== b.start ? `${a.date !== b.date ? `${mdw(a.date)} ` : ''}${hm(a.start)}へ` : '', a.staffId !== b.staffId ? `${who(b.staffId)} → ${who(a.staffId)}` : ''].filter(Boolean).join('、') || '内容が変わりました'}</p>;
        })}</section>}
      </>}
    </main>
  );
}
