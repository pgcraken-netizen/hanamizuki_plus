'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CompatCheck } from '@/components/admin/CompatCheck';
import { MakeStep } from '@/components/admin/MakeStep';
import { PeopleStep } from '@/components/admin/PeopleStep';
import { ImportKoutei } from '@/components/admin/ImportKoutei';
import { ImportRoster } from '@/components/admin/ImportRoster';
import { ReviewStep } from '@/components/admin/ReviewStep';
import { useEditMonth, useStore } from '@/components/admin/store';
import { Icon, Modal, call, useBusy, type IconName } from '@/components/ui';
import { diffDocs, warningsFor, type Warning } from '@/lib/engine';
import { activeIn, clientsWithoutVisits, monthClients } from '@/lib/month';
import { printSheets, savePptx } from '@/lib/output';
import { kinmuSheet, kouteiSheet } from '@/lib/sheet';
import { addMonths, jpMonth, md, mondayOf, mondaysIn, monthOf, stampJst } from '@/lib/time';

type Step = 'staff' | 'clients' | 'compat' | 'make' | 'review';
const STEPS: [Step, string, IconName, string][] = [
  ['staff', '職員', 'people', '先月と同じ顔ぶれか確かめます'],
  ['clients', '利用者様', 'home', '始まる方、終わる方、お休みの方を入れます'],
  ['compat', '相性', 'heart', 'お一人ずつ「先月と同じでいいですか？」に答えます'],
  ['make', 'シフト表', 'cal', '自動でできた案から選び、手直しします'],
  ['review', '確認・確定', 'map', '地図と忙しさを見て、よければ確定します'],
];

export default function Page() {
  const s = useStore();
  const editMonth = useEditMonth();
  const { month, ctx, rows } = s;
  const doc = ctx.docs[month];
  const row = rows[month];
  const [step, setStep] = useState<Step | null>(null);
  const [out, setOut] = useState(false);
  const [load, setLoad] = useState<'roster' | 'weeks' | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [spot, setSpot] = useState<{ n: number; visit: string | null }>({ n: 0, visit: null });

  const day = date && (monthOf(date) === month || mondaysIn(month).includes(mondayOf(date))) ? date : monthOf(s.today) === month ? s.today : `${month}-01`;
  const changed = useMemo(() => (doc && s.published[month] ? diffDocs(s.published[month], doc).length : 0), [doc, s.published, month]);
  const need = useMemo(() => monthClients(ctx, month), [ctx, month]);
  const published = !!row?.publishedVersion;
  const left = doc ? need.filter((c) => !doc.compat[c.id] && !doc.hold?.compat?.[c.id]).length : 0;
  const people = { staff: s.staff.filter((x) => activeIn(x, month)).length, clients: s.clients.filter((x) => activeIn(x, month)).length };
  const warns = useMemo(() => (doc && !doc.prep ? warningsFor(ctx, month) : []), [doc, ctx, month]);
  const lacking = useMemo(() => clientsWithoutVisits(ctx, month).length, [ctx, month]);
  const noPlace = need.filter((c) => c.lat === null).length;
  const bad = BAD.map(([type, text]) => ({ type, text, list: warns.filter((w) => w.type === type) })).filter((b) => b.list.length);
  const badCount = bad.reduce((n, b) => n + b.list.length, 0);
  // 仕組みが変わる前に確定した月は、名簿の確認の記録がなくても済んだものとして扱う
  const ok: Record<Step, boolean> = { staff: published || !!doc?.checked?.staff, clients: published || !!doc?.checked?.clients, compat: !!doc && !left, make: !!doc && !doc.prep && !badCount, review: published && !changed };
  const held = (k: 'staff' | 'clients' | 'compat') => Object.keys(doc?.hold?.[k] ?? {}).length;
  const status: Record<Step, string> = {
    staff: `${people.staff}名${held('staff') ? `・保留${held('staff')}` : ''}`,
    clients: `${people.clients}名${held('clients') ? `・保留${held('clients')}` : ''}`,
    compat: left ? `あと${left}名` : held('compat') ? `保留${held('compat')}` : '確認ずみ',
    make: doc?.prep ? '案を選ぶ' : badCount ? `直す所 ${badCount}件` : 'できました',
    review: published ? (changed ? `変更${changed}件` : `第${row.publishedVersion}版`) : doc?.prep ? '④のあと' : '確定する',
  };
  const mark = (k: Step): Mark => (ok[k] ? 'ok' : k === 'make' && !doc?.prep ? 'ng' : 'todo');
  const now: Step = step ?? (published ? 'review' : (STEPS.find(([k]) => !ok[k])?.[0] ?? 'review'));
  const i = STEPS.findIndex(([k]) => k === now);
  const move = (k: Step) => { setStep(k); scrollTo({ top: 0 }); };
  const next = () => {
    if ((now === 'staff' || now === 'clients') && !doc.checked?.[now]) editMonth([{ t: 'checked', kind: now, value: { at: new Date().toISOString(), by: s.admin.name } }], month);
    move(STEPS[i + 1][0]);
  };
  const jump = (w?: Warning) => {
    if (w?.date) setDate(w.date);
    setSpot((o) => ({ n: o.n + 1, visit: w?.visitIds[0] ?? null }));
    move('make');
  };
  // まだの所と直す所だけを、押せばその作業に移れる形で並べる
  const todo: { mark: Mark; text: string; act: string; on?: () => void; href?: string }[] = !doc ? [] : [
    ...(ok.staff ? [] : [{ mark: 'todo' as const, text: '①職員の顔ぶれの確認', act: '確認する', on: () => move('staff') }]),
    ...(held('staff') ? [{ mark: 'hold' as const, text: `①職員　${held('staff')}名`, act: '決める', on: () => move('staff') }] : []),
    ...(ok.clients ? [] : [{ mark: 'todo' as const, text: '②利用者様の確認', act: '確認する', on: () => move('clients') }]),
    ...(held('clients') ? [{ mark: 'hold' as const, text: `②利用者様　${held('clients')}名`, act: '決める', on: () => move('clients') }] : []),
    ...(noPlace ? [{ mark: 'todo' as const, text: `②地図の場所　${noPlace}名`, act: '登録する', href: '/admin/map' }] : []),
    ...(left ? [{ mark: 'todo' as const, text: `③相性の確認　あと${left}名`, act: '登録する', on: () => move('compat') }] : []),
    ...(held('compat') ? [{ mark: 'hold' as const, text: `③相性　${held('compat')}名`, act: '決める', on: () => move('compat') }] : []),
    ...(doc.prep ? [{ mark: 'todo' as const, text: '④シフトの案を選ぶ', act: '作る', on: () => move('make') }] : []),
    ...bad.map((b) => ({ mark: 'ng' as const, text: `④${b.text}　${b.list.length}件`, act: '直す', on: () => jump(b.list[0]) })),
    ...(lacking ? [{ mark: 'todo' as const, text: `④予定がない利用者様　${lacking}名`, act: '入れる', on: () => jump() }] : []),
    ...(!doc.prep && !ok.review ? [{ mark: 'todo' as const, text: published ? `⑤変更${changed}件の確定` : '⑤シフトの確定', act: '確定へ', on: () => move('review') }] : []),
  ];
  const go = (m: string) => { setStep(null); setDate(null); s.setMonth(m); };
  const nextLabel = now === 'staff' ? `この${people.staff}名でよい。利用者様の確認へ` : now === 'clients' ? `この${people.clients}名でよい。相性の確認へ` : now === 'compat' ? (left ? `あと${left}名を残して、シフト表へ` : 'シフト表をつくる') : '確認して確定へ';
  return (
    <>
      <div className="row">
        <button type="button" className="btn icon" aria-label="前の月" onClick={() => go(addMonths(month, -1))}><Icon n="left" /></button>
        <h1>{jpMonth(month)}のシフト</h1>
        <button type="button" className="btn icon" aria-label="次の月" onClick={() => go(addMonths(month, 1))}><Icon n="right" /></button>
        {!doc ? <span className="pill gray">まだありません</span> : !published ? <span className="pill">作成中（従業員には見えていません）</span> : changed ? <span className="pill warn">まだ確定していない変更 {changed}件</span> : <span className="pill done"><Icon n="check" size={16} />第{row.publishedVersion}版　{stampJst(row.publishedAt)} 確定</span>}
        <div className="grow" />
        {doc && <>
          <button type="button" className="btn quiet" disabled={!s.canUndo} onClick={s.undo}><Icon n="undo" />元に戻す</button>
          {!doc.prep && <button type="button" className="btn sub" onClick={() => setOut(true)}><Icon n="out" />Excelなどで出す</button>}
        </>}
      </div>
      {!doc ? <Start setLoad={setLoad} /> : <>
        <ol className="flow" data-step={now}>
          {STEPS.map(([k, t], n) => (
            <li key={k}><button type="button" className={mark(k)} aria-current={now === k ? 'step' : undefined} disabled={k === 'review' && !!doc.prep} onClick={() => move(k)}>
              <i>{ok[k] ? <Icon n="check" size={18} w={2.6} /> : n + 1}</i><span className="grow"><b>{t}</b><small>{status[k]}</small></span><em className={`mk ${mark(k)}`}>{MARK[mark(k)]}</em></button></li>
          ))}
        </ol>
        {month >= monthOf(s.today) && <Todo list={todo} />}
        <div><h2>{'①②③④⑤'[i]} {now === 'staff' ? '職員の確認' : now === 'clients' ? '利用者様の確認' : now === 'compat' ? '相性の確認' : now === 'make' ? 'シフト表をつくる' : '確認して確定する'}</h2></div>
        {now === 'staff' && <PeopleStep key="staff" kind="staff" month={month} />}
        {now === 'clients' && <PeopleStep key="clients" kind="clients" month={month} />}
        {now === 'compat' && <CompatCheck month={month} />}
        {now === 'make' && <MakeStep key={`${month}${spot.n}`} focus={spot.visit} day={day} setDay={setDate} />}
        {now === 'review' && !doc.prep && <ReviewStep day={day} setDay={setDate} goto={(w) => jump(w)} />}
        {now !== 'review' && <div className="nextbar">
          {i > 0 && <button type="button" className="btn quiet back" aria-label={`${STEPS[i - 1][1]}に戻る`} onClick={() => move(STEPS[i - 1][0])}><Icon n="left" size={18} /><span>{STEPS[i - 1][1]}に戻る</span></button>}
          <div className="grow" />
          {!(now === 'make' && doc.prep) && <button type="button" className="btn" onClick={next}>{nextLabel}<Icon n="right" size={18} /></button>}
        </div>}
      </>}
      {load === 'roster' && <ImportRoster onClose={() => setLoad(null)} onNext={() => setLoad('weeks')} />}
      {load === 'weeks' && <ImportKoutei onClose={() => setLoad(null)} />}
      {out && <OutputModal day={day} onClose={() => setOut(false)} />}
    </>
  );
}

type Mark = 'ok' | 'ng' | 'todo' | 'hold';
const MARK: Record<Mark, string> = { ok: 'OK', ng: 'NG', todo: '未実施', hold: '保留' };
const BAD: [Warning['type'], string][] = [['open', '担当がまだ'], ['overlap', '時間の重なり'], ['off', 'お休み・時間外の訪問'], ['ng', '相性が × の組み合わせ']];

function Todo({ list }: { list: { mark: Mark; text: string; act: string; on?: () => void; href?: string }[] }) {
  if (!list.length) return <p className="pill done" style={{ alignSelf: 'flex-start' }}><Icon n="check" size={16} />残っている作業はありません</p>;
  return (
    <section className="todos" aria-label="残っている作業">
      <h3>残っている作業　{list.length}件</h3>
      <ul>{list.map((x) => {
        const inner = <><em className={`mk ${x.mark}`}>{MARK[x.mark]}</em><span className="grow">{x.text}</span><u>{x.act}<Icon n="right" size={14} w={2.4} /></u></>;
        return <li key={x.mark + x.text}>{x.href ? <Link href={x.href}>{inner}</Link> : <button type="button" onClick={x.on}>{inner}</button>}</li>;
      })}</ul>
    </section>
  );
}

/** まだ何もない月の入り口。5つの手順を見せてから始める */
function Start({ setLoad }: { setLoad: (k: 'roster' | 'weeks') => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const n = Number(s.month.slice(5));
  const src = [addMonths(s.month, -1), addMonths(s.month, -2)].some((m) => s.allMonths.includes(m));
  return (
    <section className="card col" style={{ maxWidth: 760 }}>
      <h2>{n}月のシフトを、5つの手順でつくります</h2>
      <ol className="intro">{STEPS.map(([k, t, icon, d]) => <li key={k}><i><Icon n={icon} /></i><span><b>{t}</b><br /><span className="mut">{d}</span></span></li>)}</ol>
      {!s.staff.length ? <div className="row notice"><Icon n="people" /><p className="grow"><em className="mk todo">未実施</em>　はじめに名簿が必要です。過去のExcel（名簿・行程表・出勤簿など）を選ぶと、まとめて登録できます。<br /><span className="mut">控えのファイルをお持ちの方は、<Link href="/admin/settings">設定</Link>の「控えのファイルから戻す」が早いです。</span></p><button type="button" className="btn" onClick={() => setLoad('roster')}>過去のExcelから名簿をつくる</button></div>
        : !src && <div className="row notice"><Icon n="table" /><p className="grow"><em className="mk todo">未実施</em>　もとになる先月の表がありません。先に今の行程表Excelを読み込むと、楽に始められます。</p><button type="button" className="btn sub" onClick={() => setLoad('weeks')}>行程表Excelを読み込む</button></div>}
      <button type="button" className="btn big" disabled={busy || !s.staff.length} onClick={() => void run(async () => { await s.flush(); await call('/api/admin/month', { action: 'create', month: s.month }); await s.reload(); })}>{busy ? '準備しています…' : `${n}月のシフトづくりを始める`}</button>
      <p className="mut">途中でやめても、続きから始められます。</p>
    </section>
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
