'use client';
import Link from 'next/link';
import { UpdateStamp, myChanges, useStaff } from '@/components/staff';
import { Icon } from '@/components/ui';
import { KIND_LABEL } from '@/lib/defaults';
import { addDays, hm, jpDate, mdw, monthOf } from '@/lib/time';
import type { Change } from '@/lib/types';

const PLAN: Record<string, string> = { '－': 'お休みの日です', 有: 'お休み（有休）の日です' };

export default function Page() {
  const { token, view, date, setDate, me, chooseMe } = useStaff();
  const doc = view.docs[monthOf(date)];
  const today = date === view.today;
  const client = (id?: string | null) => (id ? `${view.names.clients[id]?.name ?? ''}様` : '');
  const mine = me ? (doc?.visits.filter((v) => v.date === date && v.staffId === me && v.kind !== 'off') ?? []).sort((a, b) => a.start - b.start) : [];
  const visits = mine.filter((v) => v.kind === 'visit');
  const plan = me ? doc?.roster[me]?.[date]?.plan : undefined;
  const changes = me ? myChanges(view, me, date, addDays(date, 6)) : [];
  const partner = (v: (typeof mine)[number]) => doc!.visits.filter((o) => o.id !== v.id && o.date === v.date && o.clientId === v.clientId && o.start === v.start && o.staffId && o.staffId !== me).map((o) => view.names.staff[o.staffId!]?.short);
  const say = (c: Change) => {
    const b = c.before;
    const a = c.after;
    if (a && a.staffId === me && (!b || b.staffId !== me)) return `${mdw(a.date)} ${hm(a.start)} の訪問が増えました`;
    if (b && b.staffId === me && (!a || a.staffId !== me)) return `${mdw(b.date)} ${hm(b.start)} の訪問がなくなりました`;
    if (a && b && (a.date !== b.date || a.start !== b.start)) return `${mdw(b.date)} ${hm(b.start)} の訪問が ${a.date !== b.date ? `${mdw(a.date)} ` : ''}${hm(a.start)} に変わりました`;
    return `${mdw((a ?? b)!.date)} ${hm((a ?? b)!.start)} の予定の内容が変わりました`;
  };
  return (
    <main className="staff">
      <section className="hero"><img src="/flower.png" alt="" />
        <strong style={{ color: 'var(--main)' }}>{today ? '今日もよろしくお願いします' : '予定を見ています'}</strong>
        <div className="d">{jpDate(date)}</div>
        {me && <div className="c">{visits.length ? <><b className="num">{visits.length}</b> <strong>件の訪問</strong>　<span className="num">{hm(visits[0].start)}〜{hm(visits[visits.length - 1].end)}</span></> : PLAN[plan ?? ''] ?? (view.holidays[date] ? `${view.holidays[date]}の日です` : doc ? '訪問の予定はありません' : 'この日のシフトはまだ出ていません')}</div>}
      </section>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn icon" aria-label="前の日" onClick={() => setDate(addDays(date, -1))}><Icon n="left" /></button>
        {today ? <UpdateStamp view={view} date={date} /> : <button type="button" className="btn quiet" onClick={() => setDate(view.today)}>今日に戻る</button>}
        <button type="button" className="btn icon" aria-label="次の日" onClick={() => setDate(addDays(date, 1))}><Icon n="right" /></button>
      </div>
      {!me ? <section className="card col" style={{ alignItems: 'center', textAlign: 'center' }}><p>お名前を選ぶと、今日の予定が出ます。</p><button type="button" className="btn big" onClick={chooseMe}>お名前を選ぶ</button></section> : <>
        {changes.length > 0 && <section className="notice"><Icon n="bell" /><div><strong>変更が{changes.length}件あります</strong>{changes.slice(0, 5).map((c, i) => <div key={i} className="small">{say(c)}</div>)}{changes.length > 5 && <div className="small">ほか{changes.length - 5}件</div>}</div></section>}
        {mine.map((v) => {
          const p = v.kind === 'visit' ? partner(v) : [];
          return (
            <section key={v.id} className={`card visit${v.red ? ' changed' : ''}`}>
              <span className="t num" style={v.red ? { color: 'var(--chg)' } : undefined}>{hm(v.start)}</span>
              <span><span className="n">{v.kind === 'visit' ? client(v.clientId) : v.title || KIND_LABEL[v.kind]}</span> <span className="mut num">{hm(v.end)}まで</span>{p.length > 0 && <><br /><span className="mut">{p.join('さん・')}さんといっしょ</span></>}{v.note && <><br /><span className="small">{v.note}</span></>}</span>
              {v.red ? <span className="chg">変更</span> : <span />}
            </section>
          );
        })}
        {date <= view.today && <Link className="btn sub big" href={`/s/${token}/record`}><Icon n="pen" />{today ? '今日の予実記録をつける' : 'この日の予実記録をつける'}</Link>}
      </>}
    </main>
  );
}
