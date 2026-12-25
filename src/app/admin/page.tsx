'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CompatCheck } from '@/components/admin/CompatCheck';
import { MakeStep } from '@/components/admin/MakeStep';
import { PeopleStep } from '@/components/admin/PeopleStep';
import { ReviewStep } from '@/components/admin/ReviewStep';
import { useEditMonth, useStore } from '@/components/admin/store';
import { Icon, Modal, call, useBusy, type IconName } from '@/components/ui';
import { diffDocs } from '@/lib/engine';
import { activeIn, monthClients } from '@/lib/month';
import { printSheets, savePptx } from '@/lib/output';
import { kinmuSheet, kouteiSheet } from '@/lib/sheet';
import { addMonths, jpMonth, md, mondayOf, mondaysIn, monthOf, stampJst } from '@/lib/time';

type Step = 'staff' | 'clients' | 'compat' | 'make' | 'review';
const STEPS: [Step, string, IconName, string][] = [
  ['staff', '職員', 'people', '先月と同じ顔ぶれか確かめます'],
  ['clients', '利用者様', 'home', '始まる方、終わる方、お休みの方を入れます'],
  ['compat', '相性', 'heart', 'お一人ずつ「先月と同じでいいですか？」に答えます'],
  ['make', 'シフト表', 'cal', '自動でできた案から選び、手直しします'],
  ['review', '確認して確定', 'map', '地図と忙しさを見て、よければ確定します'],
];

export default function Page() {
  const s = useStore();
  const editMonth = useEditMonth();
  const { month, ctx, rows } = s;
  const doc = ctx.docs[month];
  const row = rows[month];
  const [step, setStep] = useState<Step | null>(null);
  const [out, setOut] = useState(false);
  const [date, setDate] = useState<string | null>(null);

  const day = date && (monthOf(date) === month || mondaysIn(month).includes(mondayOf(date))) ? date : monthOf(s.today) === month ? s.today : `${month}-01`;
  const changed = useMemo(() => (doc && s.published[month] ? diffDocs(s.published[month], doc).length : 0), [doc, s.published, month]);
  const need = useMemo(() => monthClients(ctx, month), [ctx, month]);
  const published = !!row?.publishedVersion;
  const left = doc ? need.filter((c) => !doc.compat[c.id] && !doc.hold?.compat?.[c.id]).length : 0;
  const open = doc?.visits.filter((v) => !v.staffId && v.kind !== 'off' && v.kind !== 'free').length ?? 0;
  const people = { staff: s.staff.filter((x) => activeIn(x, month)).length, clients: s.clients.filter((x) => activeIn(x, month)).length };
  // 仕組みが変わる前に確定した月は、名簿の確認の記録がなくても済んだものとして扱う
  const ok: Record<Step, boolean> = { staff: published || !!doc?.checked?.staff, clients: published || !!doc?.checked?.clients, compat: !!doc && !left, make: !!doc && !doc.prep && !open, review: published && !changed };
  const held = (k: 'staff' | 'clients' | 'compat') => Object.keys(doc?.hold?.[k] ?? {}).length;
  const status: Record<Step, string> = {
    staff: `${people.staff}名${held('staff') ? `・保留${held('staff')}` : ''}`,
    clients: `${people.clients}名${held('clients') ? `・保留${held('clients')}` : ''}`,
    compat: left ? `あと${left}名` : held('compat') ? `保留${held('compat')}` : '確認ずみ',
    make: doc?.prep ? 'これから' : open ? `担当がまだ ${open}件` : 'できました',
    review: published ? (changed ? `変更${changed}件` : `第${row.publishedVersion}版`) : 'まだ',
  };
  const now: Step = step ?? (published ? 'review' : (STEPS.find(([k]) => !ok[k])?.[0] ?? 'review'));
  const i = STEPS.findIndex(([k]) => k === now);
  const move = (k: Step) => { setStep(k); scrollTo({ top: 0 }); };
  const next = () => {
    if ((now === 'staff' || now === 'clients') && !doc.checked?.[now]) editMonth([{ t: 'checked', kind: now, value: { at: new Date().toISOString(), by: s.admin.name } }], month);
    move(STEPS[i + 1][0]);
  };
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
      {!doc ? <Start /> : <>
        <ol className="flow">
          {STEPS.map(([k, t], n) => (
            <li key={k}><button type="button" className={ok[k] ? 'ok' : ''} aria-current={now === k ? 'step' : undefined} disabled={k === 'review' && !!doc.prep} onClick={() => move(k)}>
              <i>{ok[k] ? <Icon n="check" size={18} w={2.6} /> : n + 1}</i><span><b>{t}</b><small>{status[k]}</small></span></button></li>
          ))}
        </ol>
        <div><h2>{'①②③④⑤'[i]} {now === 'staff' ? '職員の確認' : now === 'clients' ? '利用者様の確認' : now === 'compat' ? '相性の確認' : now === 'make' ? 'シフト表をつくる' : '確認して確定する'}</h2></div>
        {now === 'staff' && <PeopleStep key="staff" kind="staff" month={month} />}
        {now === 'clients' && <PeopleStep key="clients" kind="clients" month={month} />}
        {now === 'compat' && <CompatCheck month={month} />}
        {now === 'make' && <MakeStep key={month} day={day} setDay={setDate} />}
        {now === 'review' && !doc.prep && <ReviewStep day={day} setDay={setDate} goto={(d) => { setDate(d); move('make'); }} />}
        {now !== 'review' && <div className="nextbar">
          {i > 0 && <button type="button" className="btn quiet back" aria-label={`${STEPS[i - 1][1]}に戻る`} onClick={() => move(STEPS[i - 1][0])}><Icon n="left" size={18} /><span>{STEPS[i - 1][1]}に戻る</span></button>}
          <div className="grow" />
          {!(now === 'make' && doc.prep) && <button type="button" className="btn" onClick={next}>{nextLabel}<Icon n="right" size={18} /></button>}
        </div>}
      </>}
      {out && <OutputModal day={day} onClose={() => setOut(false)} />}
    </>
  );
}

/** まだ何もない月の入り口。5つの手順を見せてから始める */
function Start() {
  const s = useStore();
  const [busy, run] = useBusy();
  const n = Number(s.month.slice(5));
  const src = [addMonths(s.month, -1), addMonths(s.month, -2)].some((m) => s.allMonths.includes(m));
  return (
    <section className="card col" style={{ maxWidth: 760 }}>
      <h2>{n}月のシフトを、5つの手順でつくります</h2>
      <ol className="intro">{STEPS.map(([k, t, icon, d]) => <li key={k}><i><Icon n={icon} /></i><span><b>{t}</b><br /><span className="mut">{d}</span></span></li>)}</ol>
      {!s.staff.length ? <p className="pill info" style={{ whiteSpace: 'normal', display: 'block' }}>はじめての方は、<Link href="/admin/settings">設定</Link>の「控えのファイルから戻す」で最初のデータを読み込むか、<Link href="/admin/list">名簿</Link>で職員を登録してください。</p>
        : !src && <p className="pill warn" style={{ whiteSpace: 'normal' }}>もとになる先月の表がありません。先に<Link href="/admin/settings">設定</Link>から今の行程表Excelを取り込むと、楽に始められます。</p>}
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
