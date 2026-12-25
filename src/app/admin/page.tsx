'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CompatCheck } from '@/components/admin/CompatCheck';
import { KinmuView } from '@/components/admin/Kinmu';
import { Koutei, type Slot } from '@/components/admin/Koutei';
import { LineResult } from '@/components/admin/LineResult';
import { useStore } from '@/components/admin/store';
import { NewVisit, VisitPanel } from '@/components/admin/VisitPanel';
import { Icon, Modal, Seg, call, useBusy, useSay } from '@/components/ui';
import { KIND_COLOR, LUNCH_COLOR } from '@/lib/defaults';
import { autoFill, diffDocs, moveOps, warningsFor, type Warning } from '@/lib/engine';
import { printSheets, savePptx } from '@/lib/output';
import { kinmuSheet, kouteiSheet } from '@/lib/sheet';
import { WD, addDays, addMonths, dayOf, jpDate, jpMonth, md, mondayOf, mondaysIn, monthOf, stampJst, weekDates, weekday } from '@/lib/time';
import type { Visit } from '@/lib/types';

type Step = 'copy' | 'compat' | 'rest' | 'fix' | 'publish';
const STEPS: [Step, string][] = [['copy', '先月をコピー'], ['compat', '相性を確認'], ['rest', '休みを入れる'], ['fix', '手直し'], ['publish', '正式保存']];

export default function Page() {
  const s = useStore();
  const { month, ctx, rows } = s;
  const doc = ctx.docs[month];
  const row = rows[month];
  const [step, setStep] = useState<Step | null>(null);
  const [out, setOut] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);

  const now: Step = !doc ? 'copy' : (step ?? (row?.publishedVersion ? 'fix' : 'compat'));
  const day = date && (monthOf(date) === month || mondaysIn(month).includes(mondayOf(date))) ? date : monthOf(s.today) === month ? s.today : `${month}-01`;
  const need = useMemo(() => new Set(doc?.visits.filter((v) => v.kind === 'visit').map((v) => v.clientId)), [doc]);
  const compatDone = !!doc && [...need].every((id) => doc.compat[id!]);
  const open = doc?.visits.filter((v) => !v.staffId && v.kind !== 'off' && v.kind !== 'free').length ?? 0;
  const changed = useMemo(() => (doc && s.published[month] ? diffDocs(s.published[month], doc).length : 0), [doc, s.published, month]);
  const ok: Record<Step, boolean> = { copy: !!doc, compat: compatDone, rest: !!doc && (['fix', 'publish'].includes(now) || !!row?.publishedVersion), fix: !!doc && !open, publish: !!row?.publishedVersion && !changed };

  const go = (m: string) => { setStep(null); setDate(null); s.setMonth(m); };
  return (
    <>
      <div className="row">
        <button type="button" className="btn icon" aria-label="前の月" onClick={() => go(addMonths(month, -1))}><Icon n="left" /></button>
        <h1>{jpMonth(month)}のシフト</h1>
        <button type="button" className="btn icon" aria-label="次の月" onClick={() => go(addMonths(month, 1))}><Icon n="right" /></button>
        {!doc ? <span className="pill gray">まだありません</span> : !row?.publishedVersion ? <span className="pill">作成中</span> : changed ? <span className="pill warn">まだ出していない変更 {changed}件</span> : <span className="pill done"><Icon n="check" size={16} />正式保存ずみ</span>}
        <div className="grow" />
        {doc && <>
          <button type="button" className="btn quiet" disabled={!s.canUndo} onClick={s.undo}><Icon n="undo" />元に戻す</button>
          <button type="button" className="btn sub" onClick={() => setOut(true)}><Icon n="out" />Excelなどで出す</button>
          {now !== 'publish' && <button type="button" className="btn" onClick={() => setStep('publish')}>正式保存へ</button>}
        </>}
      </div>
      {doc && row && <p className="mut">{row.publishedVersion ? `正式保存：${stampJst(row.publishedAt)}　${row.publishedBy}さん（第${row.publishedVersion}版）` : `作成：${stampJst(row.createdAt)}　${row.createdBy}さん。まだ従業員には見えていません。`}</p>}
      <ol className="steps">
        {STEPS.map(([k, t], i) => (
          <li key={k}><button type="button" className={ok[k] && now !== k ? 'ok' : ''} aria-current={now === k ? 'step' : undefined} disabled={!doc && k !== 'copy'} onClick={() => setStep(k)}><i>{ok[k] && now !== k ? <Icon n="check" size={16} w={2.4} /> : i + 1}</i>{t}</button></li>
        ))}
      </ol>
      {now === 'copy' && <CopyStep />}
      {now === 'compat' && <><CompatCheck month={month} /><Next onClick={() => setStep('rest')}>次へ：休みを入れる</Next></>}
      {now === 'rest' && doc && <><section className="card"><KinmuView doc={doc} names={s.names} holidays={s.holidays} onEdit={s.edit} /></section><Next onClick={() => setStep('fix')}>次へ：行程表を手直しする</Next></>}
      {now === 'fix' && doc && <FixStep day={day} setDay={setDate} />}
      {now === 'publish' && doc && <PublishStep onDone={setLine} goto={(d) => { setDate(d); setStep('fix'); }} changed={changed} />}
      {out && <OutputModal day={day} onClose={() => setOut(false)} />}
      {line && <LineResult text={line} onClose={() => setLine(null)} />}
    </>
  );
}

const Next = ({ onClick, children }: { onClick: () => void; children: string }) => <div><button type="button" className="btn" onClick={onClick}>{children}<Icon n="right" size={18} /></button></div>;

function CopyStep() {
  const s = useStore();
  const [busy, run] = useBusy();
  const [sure, setSure] = useState(false);
  const doc = s.ctx.docs[s.month];
  const row = s.rows[s.month];
  const src = [addMonths(s.month, -1), addMonths(s.month, -2)].filter((m) => s.allMonths.includes(m));
  const act = (action: string, ok: string) => run(async () => { await s.flush(); await call('/api/admin/month', { action, month: s.month }); await s.reload(); }, ok);
  return (
    <section className="card col" style={{ maxWidth: 720 }}>
      <h2>先月の予定を写して、{Number(s.month.slice(5))}月の表を作ります</h2>
      <p>4週間前の同じ曜日から、時間と担当を写します。担当の方がいない訪問は「担当がまだ」になり、祝日や毎週ではない訪問には確認の印が付きます。</p>
      {!doc ? <>
        {!s.staff.length && <p className="pill info" style={{ whiteSpace: 'normal', display: 'block' }}>はじめての方は、<Link href="/admin/settings">設定</Link>の「控えのファイルから戻す」で、最初のデータを読み込んでください。</p>}
        {!!s.staff.length && !src.length && <p className="pill warn" style={{ whiteSpace: 'normal' }}>写す元になる先月の表がありません。先に「設定」から今の行程表Excelを取り込むと、楽に始められます。</p>}
        <div><button type="button" className="btn" disabled={busy} onClick={() => void act('create', `${Number(s.month.slice(5))}月の表ができました`)}>{busy ? '作っています…' : `${Number(s.month.slice(5))}月の表を作る`}</button></div>
      </> : row?.publishedVersion ? <p className="pill done" style={{ alignSelf: 'flex-start' }}>もう作ってあります</p> : <>
        <p className="pill done" style={{ alignSelf: 'flex-start' }}>もう作ってあります</p>
        <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />今までの手直しを消して、写すところからやり直す</label>
        <div><button type="button" className="btn danger" disabled={!sure || busy} onClick={() => void act('drop', '最初に戻しました').then(() => setSure(false))}>この月をやり直す</button></div>
      </>}
    </section>
  );
}

function FixStep({ day, setDay }: { day: string; setDay: (d: string) => void }) {
  const s = useStore();
  const say = useSay();
  const { ctx, names, month } = s;
  const [view, setView] = useState<'week' | 'day'>('week');
  const [sel, setSel] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [more, setMore] = useState(false);
  const [big, setBig] = useState(false);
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
      <section className="card grow">
        <div className="row" style={{ marginBottom: 12 }}>
          <button type="button" className="btn icon" aria-label={view === 'day' ? '前の日' : '前の週'} onClick={() => setDay(addDays(view === 'day' ? shownDay : monday, -step - (view === 'day' && weekday(shownDay) === 1 ? 1 : 0)))}><Icon n="left" /></button>
          <strong style={{ fontSize: 18 }}>{view === 'day' ? jpDate(shownDay) : `${jpDate(week[0])}〜 ${dayOf(week[5])}日（${WD[6]}）`}</strong>
          <button type="button" className="btn icon" aria-label={view === 'day' ? '次の日' : '次の週'} onClick={() => setDay(addDays(view === 'day' ? shownDay : monday, step + (view === 'day' && weekday(shownDay) === 6 ? 1 : 0)))}><Icon n="right" /></button>
          <div className="grow" />
          <button type="button" className="btn sub" onClick={fill}>仮の担当を入れる</button>
          <Seg label="表示" value={view} onChange={setView} options={[['week', '1週間'], ['day', '1日']]} />
          <Seg label="表の大きさ" value={big ? 'big' : 'fit'} onChange={(v) => setBig(v === 'big')} options={[['fit', '全体'], ['big', '大きく']]} />
        </div>
        <Koutei docs={ctx.docs} names={names} monday={monday} days={days} minWidth={big ? 1280 : 760} selected={sel} marks={marks} onSelect={choose} onEmpty={(x) => { setSel(null); setSlot(x); }} onMove={move} />
        <div className="legend" style={{ marginTop: 12 }}>
          {[[KIND_COLOR.visit, '訪問'], [KIND_COLOR.off, 'お休み'], [KIND_COLOR.office, '事務所・会議'], [KIND_COLOR.clerk, '書記'], [LUNCH_COLOR, '昼休み']].map(([c, t]) => <span key={t}><i style={{ background: c }} />{t}</span>)}
          <span><i style={{ border: '2px solid var(--err)' }} />担当がまだ</span><span>★ 2人目</span><span><b style={{ color: 'red' }}>赤字</b>変わった所</span>
        </div>
        <p className="mut" style={{ marginTop: 6 }}>つかんで別の人の行へ動かすと、担当が替わります。空いているマスを押すと、予定を追加できます。</p>
      </section>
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

function Warnings({ list, onPick }: { list: Warning[]; onPick?: (w: Warning) => void }) {
  if (!list.length) return <p style={{ marginTop: 8 }}>気になるところはありません。</p>;
  return (
    <ul className="warns" style={{ marginTop: 8 }}>
      {list.map((w, i) => {
        const inner = <><strong className={`mark ${w.level}`}>{w.level === 'info' ? 'i' : '!'}</strong><span>{w.text}</span></>;
        return <li key={i}>{onPick && w.date ? <button type="button" onClick={() => onPick(w)}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
  );
}

const KINDS: [Warning['type'], string][] = [['open', '担当がまだの訪問'], ['overlap', '時間の重なり'], ['off', 'お休み・時間外の訪問'], ['ng', '相性が × の組み合わせ'], ['license', '資格が条件と違う訪問'], ['busy', '件数が多い日'], ['check', '確認の印がある訪問']];

function PublishStep({ onDone, goto, changed }: { onDone: (text: string) => void; goto: (d: string) => void; changed: number }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const [reason, setReason] = useState('');
  const [hist, setHist] = useState(false);
  const row = s.rows[s.month];
  const warns = useMemo(() => warningsFor(s.ctx, s.month), [s.ctx, s.month]);
  const doc = s.ctx.docs[s.month];
  const need = new Set(doc.visits.filter((v) => v.kind === 'visit').map((v) => v.clientId));
  const left = [...need].filter((id) => !doc.compat[id!]).length;
  const info = warns.filter((w) => w.type === 'same' || w.type === 'backup');
  const save = () => run(async () => {
    await s.flush();
    const r = await call<{ lineText: string }>('/api/admin/month', { action: 'publish', months: [s.month], reason });
    await s.reload();
    onDone(r.lineText);
  });
  return (
    <div className="split">
      <section className="card col grow">
        <h2>保存の前に、気になるところ</h2>
        {left > 0 && <p><span className="pill warn">相性の確認がまだ {left}名</span></p>}
        {KINDS.map(([k, t]) => {
          const l = warns.filter((w) => w.type === k);
          return l.length ? <details key={k} open={l.length <= 5 && l[0].level === 'red'}><summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 36 }}>{t}　{l.length}件</summary><Warnings list={l} onPick={(w) => goto(w.date!)} /></details> : null;
        })}
        {!warns.some((w) => w.level !== 'info') && <p>気になるところはありません。</p>}
        {info.length > 0 && <details><summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 36 }}>担当の偏りのお知らせ　{info.length}件</summary><Warnings list={info} /></details>}
        <p className="mut">残っていても保存できます。</p>
      </section>
      <aside>
        <section className="card col">
          <h2>正式保存</h2>
          <p>保存すると、従業員の画面に出ます。保存した日と、{s.admin.name}さんのお名前が記録されます。</p>
          {!!row.publishedVersion && <>
            <p><strong>前の保存から {changed}件 変わりました。</strong></p>
            <label className="f">変わった理由（LINEの文面に入ります）<textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="例：職員の体調不良のため、担当が変わりました。" /></label>
            <p className="mut">グループLINEに貼るので、利用者様のお名前は書かないでください。</p>
          </>}
          <button type="button" className="btn big" disabled={busy || (!!row.publishedVersion && !changed)} onClick={() => void save()}>{busy ? '保存しています…' : '正式保存する'}</button>
          {!!row.publishedVersion && <button type="button" className="btn quiet" onClick={() => setHist(true)}>これまでの保存を見る</button>}
        </section>
      </aside>
      {hist && <History onClose={() => setHist(false)} />}
    </div>
  );
}

interface Saved { version: number; publishedAt: string; publishedBy: string; reason: string; changes: unknown[]; lineText: string }

function History({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const [list, setList] = useState<Saved[] | null>(null);
  useEffect(() => {
    void run(async () => setList((await call<{ history: Saved[] }>(`/api/admin/month?month=${s.month}`)).history));
  }, [run, s.month]);
  return (
    <Modal title={`${jpMonth(s.month)}の保存の記録`} onClose={onClose}>
      <p className="mut">前の版に戻すと、作成中の表がその内容になります。従業員の画面は、もう一度正式保存するまで変わりません。</p>
      {(list ?? []).map((h, i) => (
        <div key={h.version} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
          <div className="grow"><strong>第{h.version}版</strong>　{stampJst(h.publishedAt)}　{h.publishedBy}さん<br /><span className="mut">{h.version === 1 ? '最初の保存' : `${h.changes.length}件の変更`}{h.reason && `・${h.reason}`}</span>
            <details><summary className="mut" style={{ cursor: 'pointer' }}>LINEの文面</summary><div className="linebox">{h.lineText}</div></details></div>
          <button type="button" className="btn sub" disabled={busy} onClick={() => void run(async () => { await s.flush(); await call('/api/admin/month', { action: 'restore', month: s.month, version: h.version }); await s.reload(); onClose(); }, `第${h.version}版の内容に戻しました`)}>{i === 0 ? 'この版の内容に戻す（手直しを消す）' : 'この版に戻す'}</button>
        </div>
      ))}
    </Modal>
  );
}

function OutputModal({ day, onClose }: { day: string; onClose: () => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const { month, ctx, names, holidays } = s;
  const monday = mondayOf(day);
  const week = () => [kouteiSheet(ctx.docs, names, monday)];
  const all = () => mondaysIn(month).map((m) => kouteiSheet(ctx.docs, names, m));
  const roster = () => [kinmuSheet(ctx.docs[month], names, holidays)];
  const items: [string, string, string, () => ReturnType<typeof week> | ReturnType<typeof roster>][] = [
    ['行程表', `${md(monday)}からの1週間`, `type=week&d=${monday}`, week],
    ['行程表', `${jpMonth(month)}の全部の週`, `type=weeks&month=${month}`, all],
    ['勤務表', jpMonth(month), `type=kinmu&month=${month}`, roster],
  ];
  return (
    <Modal title="表を出す" onClose={onClose}>
      {items.map(([t, sub, qs, make]) => (
        <div key={qs} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div className="grow" style={{ minWidth: 180 }}><h3>{t}</h3><span className="mut">{sub}</span></div>
          <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await s.flush(); location.href = `/api/admin/export?${qs}`; })}>Excel</button>
          <button type="button" className="btn sub" disabled={busy} onClick={() => void run(() => savePptx(make(), `${t}_${qs.includes('week&') ? monday : month}`), 'PowerPointができました')}>PowerPoint</button>
          <button type="button" className="btn sub" onClick={() => printSheets(make())}>印刷・PDF</button>
        </div>
      ))}
      <p className="mut">Excelは直して使えます。PowerPointには表を画像で貼ります。PDFは、印刷の画面で「PDFに保存」を選んでください。車の使用届は「使用届」から出せます。</p>
    </Modal>
  );
}
