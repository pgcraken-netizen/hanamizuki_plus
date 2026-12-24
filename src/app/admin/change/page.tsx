'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { LineResult } from '@/components/admin/LineResult';
import { useStore } from '@/components/admin/store';
import { Icon, Seg, call, useBusy, useSay } from '@/components/ui';
import { affectedVisits, diffDocs, isActive, proposePlans, type Plan, type Trouble } from '@/lib/engine';
import { hm, jpDate, monthOf } from '@/lib/time';
import type { Op, Visit } from '@/lib/types';

interface Speech {
  lang: string;
  onresult: (e: { results: { [i: number]: { [i: number]: { transcript: string } } } }) => void;
  onend: () => void;
  onerror: () => void;
  start(): void;
}

export default function Page() {
  const s = useStore();
  const say = useSay();
  const { ctx, names } = s;
  const [busy, run] = useBusy();
  const [type, setType] = useState<'staff' | 'client'>('staff');
  const [date, setDate] = useState(s.today);
  const [staffId, setStaff] = useState('');
  const [part, setPart] = useState<'all' | 'am' | 'pm'>('all');
  const [mark, setMark] = useState<'有' | '－'>('有');
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [round, setRound] = useState(0);
  const [line, setLine] = useState<string | null>(null);
  const [canTalk, setTalk] = useState(false);
  const [hearing, setHearing] = useState(false);
  const inited = useRef(false);

  const month = monthOf(date);
  const doc = ctx.docs[month];
  // 今日の変更が多いので、開いたときは今日の月にそろえる
  useEffect(() => {
    if (!inited.current && s.month !== month) s.setMonth(month);
    inited.current = true;
    setTalk('webkitSpeechRecognition' in window || 'SpeechRecognition' in window);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pickDate = (d: string) => {
    if (!d) return;
    setDate(d);
    setPicked([]);
    setRound(0);
    if (monthOf(d) !== s.month) s.setMonth(monthOf(d));
  };

  const trouble: Trouble | null = useMemo(() => (type === 'staff' ? (staffId ? { type: 'staff', staffId, date, part, mark } : null) : picked.length ? { type: 'client', visitIds: picked } : null), [type, staffId, date, part, mark, picked]);
  const hit = useMemo(() => (trouble ? affectedVisits(ctx, trouble) : []), [ctx, trouble]);
  const plans = useMemo(() => (trouble && (hit.length || trouble.type === 'staff') ? proposePlans(ctx, trouble, round, s.today) : []), [ctx, trouble, hit, round, s.today]);
  const dayVisits = useMemo(() => (doc?.visits.filter((v) => v.date === date && v.kind === 'visit') ?? []).sort((a, b) => a.start - b.start), [doc, date]);
  const pub = s.published[month];
  const pending = useMemo(() => (doc && pub ? diffDocs(pub, doc).length : 0), [doc, pub]);

  const label = (v: Visit) => (v.kind === 'visit' ? `${names.clients[v.clientId ?? '']?.name ?? ''}様` : v.title || '予定');
  const who = (id: string | null | undefined) => (id ? `${names.staff[id]?.short ?? ''}さん` : '担当がまだ');

  const decide = (ops: Op[]) => run(async () => {
    const months = [...new Set([month, ...ops.filter((o): o is Extract<Op, { t: 'put' }> => o.t === 'put').map((o) => monthOf(o.visit.date))])].filter((m) => s.published[m]);
    s.edit(ops);
    await s.flush();
    if (months.length) {
      const r = await call<{ lineText: string }>('/api/admin/month', { action: 'publish', months, reason });
      setLine(r.lineText);
    } else say('作成中の表に入れました。正式保存すると、従業員に見えます');
    await s.reload();
    setStaff('');
    setPicked([]);
    setReason('');
    setRound(0);
  });

  const talk = () => {
    const W = window as unknown as Record<string, new () => Speech>;
    const r = new (W.SpeechRecognition ?? W.webkitSpeechRecognition)();
    r.lang = 'ja-JP';
    r.onresult = (e) => setReason((x) => `${x}${e.results[0][0].transcript}`);
    r.onend = () => setHearing(false);
    r.onerror = () => { setHearing(false); say('聞き取れませんでした。文字で入れてください', true); };
    setHearing(true);
    r.start();
  };

  return (
    <>
      <h1>急な変更を入れる</h1>
      <section className="card col">
        <div className="row">
          <Seg label="変更の種類" value={type} onChange={(t) => { setType(t); setRound(0); }} options={[['staff', '職員のお休み'], ['client', '利用者様のご都合']]} />
          <label className="f" style={{ width: 180 }}>日付<input type="date" value={date} onChange={(e) => pickDate(e.target.value)} /></label>
          {type === 'staff' && <>
            <label className="f" style={{ width: 180 }}>お休みの人<select value={staffId} onChange={(e) => { setStaff(e.target.value); setRound(0); }}><option value="">選んでください</option>{ctx.staff.filter((x) => isActive(x, date)).map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</select></label>
            <Seg label="時間帯" value={part} onChange={setPart} options={[['all', '1日'], ['am', '午前'], ['pm', '午後']]} />
            {part === 'all' && <Seg label="勤務表の印" value={mark} onChange={setMark} options={[['有', '有休'], ['－', '休み']]} />}
          </>}
        </div>
        {!doc && <p className="mut">{jpDate(date)}の表はまだありません。</p>}
        {type === 'client' && doc && (
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="mut">変わる訪問を選んでください</legend>
            <div className="grid2">{dayVisits.map((v) => <label key={v.id} className="check"><input type="checkbox" checked={picked.includes(v.id)} onChange={(e) => { setPicked(e.target.checked ? [...picked, v.id] : picked.filter((x) => x !== v.id)); setRound(0); }} />{hm(v.start)} {label(v)}（{v.staffId ? names.staff[v.staffId]?.short : 'まだ'}）</label>)}</div>
            {!dayVisits.length && <p>この日の訪問はありません。</p>}
          </fieldset>
        )}
        <label className="f">理由（LINEの文面に入ります。利用者様のお名前は書かないでください）
          <span className="row" style={{ flexWrap: 'nowrap' }}><input type="text" className="grow" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="例：職員の体調不良のため、担当が変わりました。" />
            {canTalk && <button type="button" className="btn icon" aria-label="声で入れる" disabled={hearing} onClick={talk}><Icon n="mic" /></button>}</span>
          {hearing && <span role="status">聞いています…</span>}
        </label>
      </section>

      {trouble && doc && !hit.length && type === 'staff' && (
        <section className="card row"><p className="grow">この時間に、{who(staffId)}の訪問はありません。勤務表だけを変えます。</p><button type="button" className="btn" disabled={busy} onClick={() => void decide(plans[0]?.ops ?? [])}>お休みにする</button></section>
      )}
      {!!hit.length && doc && <>
        <div className="row"><h2>変更の案</h2><span className="mut">影響のある予定　{hit.length}件</span><div className="grow" /><button type="button" className="btn sub" onClick={() => setRound(round + 1)}><Icon n="swap" />別の案を見る</button></div>
        {pending > 0 && <p className="pill warn" style={{ whiteSpace: 'normal', alignSelf: 'flex-start' }}>まだ出していない変更が{pending}件あります。案を決めると、いっしょに従業員の画面に出ます。</p>}
        <div className="plans">
          {plans.map((p) => <PlanCard key={p.key} plan={p} busy={busy} label={label} who={who} onPick={() => void decide(p.ops)} publish={!!pub} />)}
          {type === 'client' && (
            <section className="card plan">
              <h3>今回はお休みにする</h3><p className="mut">選んだ訪問を、この日だけなくします</p>
              <ul className="grow">{hit.map((v) => <li key={v.id}>{hm(v.start)} {label(v)}<br /><span className="mut">{who(v.staffId)}の予定が空きます</span></li>)}</ul>
              <button type="button" className="btn" disabled={busy} onClick={() => void decide(hit.map((v) => ({ t: 'del', id: v.id })))}>この案に決める</button>
            </section>
          )}
        </div>
        <p className="mut">案を決めずに、<Link href="/admin">行程表</Link>で直すこともできます。{type === 'staff' && <button type="button" className="btn quiet" disabled={busy} onClick={() => { s.edit(plans[0].ops.slice(0, 1)); say('お休みを入れました。行程表で代わりの人を選んでください'); }}>お休みだけ入れて、手で直す</button>}</p>
      </>}
      {line && <LineResult text={line} onClose={() => setLine(null)} />}
    </>
  );
}

function PlanCard({ plan, busy, label, who, onPick, publish }: { plan: Plan; busy: boolean; label: (v: Visit) => string; who: (id: string | null | undefined) => string; onPick: () => void; publish: boolean }) {
  return (
    <section className="card plan">
      <div className="row"><h3>{plan.title}</h3>{plan.unresolved > 0 && <span className="pill warn">決まらない訪問 {plan.unresolved}件</span>}</div>
      <p className="mut">{plan.lead}</p>
      <ul className="grow">
        {plan.moves.map((m) => {
          const when = m.after.date !== m.before.date || m.after.start !== m.before.start;
          return (
            <li key={m.before.id}><strong>{hm(m.before.start)} {label(m.before)}</strong><br />
              {m.ok ? <>{when && <><b style={{ color: 'var(--main)' }}>{m.after.date !== m.before.date ? `${jpDate(m.after.date)} ` : ''}{hm(m.after.start)}</b> に、</>}{who(m.after.staffId)}{m.after.staffId === m.before.staffId ? 'のまま' : 'へ'}</> : <span className="err">{m.note}</span>}
              {m.ok && m.note && <><br /><span className="mut">{m.note}</span></>}</li>
          );
        })}
      </ul>
      {plan.maxCount > 0 && <p className="mut">入る人の1日の件数は、多くて{plan.maxCount}件です</p>}
      <button type="button" className="btn" disabled={busy} onClick={onPick}>{publish ? 'この案に決めて保存' : 'この案に決める'}</button>
    </section>
  );
}
