'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { MapView, dayRows, visitPins, type Pin } from '@/components/VisitMap';
import { Icon, Modal, Seg, call, copyText, useBusy, useSay } from '@/components/ui';
import { diffDocs, warningsFor, type Warning } from '@/lib/engine';
import { changeLines, loadRows, monthClients, type ChangeLine } from '@/lib/month';
import { surnameInitial } from '@/lib/names';
import { WD, addDays, dayOf, daysIn, jpDate, jpMonth, mdw, mondayOf, monthOf, stampJst, weekDates, weekday } from '@/lib/time';
import type { Change } from '@/lib/types';
import { LoadGrid, LoadLegend, TimeTable } from './Load';
import { useStore } from './store';
import { KINDS, Warnings } from './Warnings';

type View = 'month' | 'week' | 'day';
interface Saved { version: number; publishedAt: string; publishedBy: string; reason: string; changes: Change[]; lineText: string }

/** ⑤ 地図と時間の表を並べて見て、よければ確定する */
export function ReviewStep({ day, setDay, goto }: { day: string; setDay: (d: string) => void; goto: (w: Warning) => void }) {
  const s = useStore();
  const { ctx, month, names, clients, staff, settings } = s;
  const doc = ctx.docs[month];
  const busy = settings.busyCount;
  const [view, setView] = useState<View>('month');
  const [only, setOnly] = useState<string | null>(null);
  const shown = weekday(day) === 0 && view === 'day' ? addDays(day, 1) : day;
  const dates = useMemo(() => (view === 'month' ? daysIn(month) : view === 'week' ? weekDates(mondayOf(shown)) : [shown]), [view, month, shown]);
  const visits = useMemo(() => {
    const want = new Set(dates);
    return [...new Set(dates.map(monthOf))].flatMap((m) => ctx.docs[m]?.visits ?? []).filter((v) => want.has(v.date));
  }, [ctx.docs, dates]);
  const before = s.published[month];
  const changes = useMemo(() => (before ? diffDocs(before, doc) : []), [before, doc]);
  const changedIds = useMemo(() => new Set(changes.flatMap((c) => (c.visitId ? [c.visitId] : []))), [changes]);
  const changedCells = useMemo(() => new Set(changes.flatMap((c) => [c.before, c.after].flatMap((x) => (x?.staffId ? [`${x.date}/${x.staffId}`] : c.staffId ? [`${c.date}/${c.staffId}`] : [])))), [changes]);
  const rows = useMemo(() => loadRows(doc, names, dates), [doc, names, dates]);
  const places = useMemo(() => Object.fromEntries(clients.filter((c) => c.lat !== null && c.lng !== null).map((c) => [c.id, { lat: c.lat!, lng: c.lng! }])), [clients]);

  const { pins, missing } = useMemo(() => {
    const by = dayRows(visits, names);
    const extra: Pin[] = [];
    if (settings.stationLat !== null && settings.stationLng !== null) extra.push({ key: 'st', lat: settings.stationLat, lng: settings.stationLng, color: '', big: '', tip: settings.stationName, kind: 'station' });
    if (view === 'day') {
      for (const x of staff) if (x.homeLat !== null && x.homeLng !== null && (only ? only === x.id : by.some((r) => r.id === x.id))) extra.push({ key: `h${x.id}`, lat: x.homeLat, lng: x.homeLng, color: x.color, big: surnameInitial(x.short), tip: `${x.short}さんの自宅`, kind: 'home' });
      const r = visitPins(by, names, places, only);
      return { pins: [...extra, ...r.pins.map((p) => (changedIds.has(p.key) ? { ...p, ring: true } : p))], missing: r.missing };
    }
    // 1週間と1か月は、同じ人が同じお宅へ行く回数を1本のピンにまとめる
    const out: Pin[] = extra;
    const none = new Set<string>();
    for (const r of by) {
      if (only && only !== r.id) continue;
      const per = new Map<string, { n: number; ring: boolean }>();
      for (const v of r.visits) if (v.clientId) {
        const o = per.get(v.clientId);
        per.set(v.clientId, { n: (o?.n ?? 0) + 1, ring: !!o?.ring || changedIds.has(v.id) });
      }
      for (const [id, { n, ring }] of per) {
        const p = places[id];
        if (p) out.push({ key: `${r.id}/${id}`, ...p, color: r.color, big: String(n), small: surnameInitial(r.name), tip: `${names.clients[id]?.name}様　${r.name}さんが${n}回`, kind: 'visit', ring });
        else none.add(id);
      }
    }
    return { pins: out, missing: [...none] };
  }, [visits, names, places, only, view, staff, settings, changedIds]);

  const move = (n: number) => {
    let d = addDays(shown, view === 'week' ? n * 7 : n);
    if (view === 'day' && weekday(d) === 0) d = addDays(d, n);
    setDay(d);
  };
  const open = (d: string, v: View) => { setDay(d); setView(v); };
  const title = view === 'month' ? jpMonth(month) : view === 'week' ? `${jpDate(dates[0])}〜 ${dayOf(dates[5])}日（${WD[6]}）` : jpDate(shown);
  const total = visits.filter((v) => v.kind === 'visit').length;
  const inside = (d: string) => monthOf(d) === month || !!ctx.docs[monthOf(d)];
  return (
    <div className="col">
      <section className="card col">
        <div className="row">
          <Seg label="表示する期間" value={view} onChange={setView} options={[['month', '1か月'], ['week', '1週間'], ['day', '1日']]} />
          {view !== 'month' && <button type="button" className="btn icon" aria-label={view === 'day' ? '前の日' : '前の週'} disabled={!inside(addDays(dates[0], -1))} onClick={() => move(-1)}><Icon n="left" /></button>}
          <h2>{title}</h2>
          {view !== 'month' && <button type="button" className="btn icon" aria-label={view === 'day' ? '次の日' : '次の週'} disabled={!inside(addDays(dates[dates.length - 1], 1))} onClick={() => move(1)}><Icon n="right" /></button>}
          <span className="mut">訪問 {total}件</span>
          <div className="grow" />
          {only && <button type="button" className="btn quiet" onClick={() => setOnly(null)}>{names.staff[only]?.short}さんだけ表示中　全員に戻す</button>}
        </div>
        <div className={`duo${view === 'day' ? ' wide' : ''}`}>
          <div className="col tight">
            <h3>訪問先の地図</h3>
            <MapView pins={pins} note={s.finding.total > 0 ? <>住所から場所を探しています　{s.finding.done} / {s.finding.total}</> : missing.length > 0 && !pins.some((p) => p.kind === 'visit') ? <>地図の場所がまだ入っていません<Link className="btn sub" href="/admin/map">訪問マップで確かめる</Link></> : null} />
            <p className="mut">ピンの色は担当の職員です。{view === 'day' ? '番号は回る順です。' : '数字は訪問の回数です。'}{changedIds.size > 0 && '赤い縁は、前の版から変わった訪問です。'}{missing.length > 0 && `　地図の場所がまだの方：${missing.length}名`}</p>
          </div>
          <div className="col tight">
            <h3>{view === 'month' ? '職員ごとの忙しさ' : '勤務のタイムテーブル'}</h3>
            {view === 'month' ? <LoadGrid rows={rows} dates={dates} busy={busy} holidays={s.holidays} only={only} changed={changedCells} onDay={(d) => open(d, 'day')} onStaff={setOnly} />
              : <TimeTable docs={ctx.docs} names={names} dates={dates} busy={busy} only={only} changed={changedIds} holidays={s.holidays} onDay={(d) => open(d, 'day')} onStaff={setOnly} />}
            <LoadLegend busy={busy} />
            <p className="mut">{view === 'month' ? '日付を押すと1日の表示に、' : '右はしの数字はその日の件数です。'}お名前を押すと、その人だけの表示になります。</p>
          </div>
        </div>
      </section>
      <Confirm changes={changes} goto={goto} />
    </div>
  );
}

function Confirm({ changes, goto }: { changes: Change[]; goto: (w: Warning) => void }) {
  const s = useStore();
  const { ctx, month, names } = s;
  const doc = ctx.docs[month];
  const row = s.rows[month];
  const version = row.publishedVersion;
  const [busy, run] = useBusy();
  const [reason, setReason] = useState('');
  const [past, setPast] = useState(false);
  const [list, setList] = useState<Saved[]>([]);
  useEffect(() => {
    if (!version) return setList([]);
    let dead = false;
    void call<{ history: Saved[] }>(`/api/admin/month?month=${month}`).then((r) => !dead && setList(r.history)).catch(() => {});
    return () => { dead = true; };
  }, [month, version]);
  const warns = useMemo(() => warningsFor(ctx, month), [ctx, month]);
  const info = warns.filter((w) => w.type === 'same' || w.type === 'backup');
  const left = monthClients(ctx, month).filter((c) => !doc.compat[c.id] && !doc.hold?.compat?.[c.id]).length;
  const holds = [
    ...Object.entries(doc.hold?.staff ?? {}).map(([id, h]) => [`${names.staff[id]?.short ?? ''}さん`, h.memo] as const),
    ...Object.entries(doc.hold?.clients ?? {}).map(([id, h]) => [`${names.clients[id]?.name ?? ''}様`, h.memo] as const),
    ...Object.entries(doc.hold?.compat ?? {}).map(([id, h]) => [`${names.clients[id]?.name ?? ''}様の相性`, h.memo] as const),
  ];
  const lines = useMemo(() => changeLines(changes, names), [changes, names]);
  const latest = list[0];
  const save = () => run(async () => {
    await s.flush();
    await call('/api/admin/month', { action: 'publish', months: [month], reason });
    setReason('');
    await s.reload();
  }, '確定しました。おつかれさまでした');
  const isNew = !version || changes.length > 0;
  return (
    <div className="duo even">
      <section className="card col">
        <h2>確定の前に見るところ</h2>
        {holds.length > 0 && <div className="col tight"><span><span className="pill warn">保留が{holds.length}件残っています</span></span><ul className="plain">{holds.map(([n, m], i) => <li key={i}><strong>{n}</strong>{m && `　${m}`}</li>)}</ul></div>}
        {left > 0 && <p><span className="pill warn">相性の確認がまだ {left}名</span></p>}
        {KINDS.map(([k, t]) => {
          const l = warns.filter((w) => w.type === k);
          return l.length ? <details key={k}><summary className="sum"><span className={`mark ${l[0].level}`}>{l[0].level === 'info' ? 'i' : '!'}</span>{t}　{l.length}件</summary><Warnings list={l} onPick={goto} /></details> : null;
        })}
        {info.length > 0 && <details><summary className="sum"><span className="mark info">i</span>担当の偏りのお知らせ　{info.length}件</summary><Warnings list={info} /></details>}
        {!warns.some((w) => w.level !== 'info') && !holds.length && !left && <p>気になるところはありません。</p>}
        <p className="mut">残っていても確定できます。押すと、④の手直しでその日が開きます。</p>
      </section>
      <div className="col">
        {isNew ? (
          <section className="card col publish">
            <div className="row"><h2 className="grow">{version ? '変更を確定する' : 'このシフトを確定する'}</h2><span className="pill">第{version + 1}版になります</span></div>
            {version > 0 && <><p><strong>第{version}版から{changes.length}件変わりました。</strong></p><Changes lines={lines} />
              <label className="f">変わった理由（LINEの文面に入ります。利用者様のお名前は書かないでください）<textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="例：職員の体調不良のため、担当が変わりました。" /></label></>}
            <p className="mut">確定すると、従業員の画面に出ます。登録した日時と{s.admin.name}さんのお名前、版の番号が残ります。</p>
            <button type="button" className="btn big" disabled={busy} onClick={() => void save()}>{busy ? '確定しています…' : `第${version + 1}版として確定する`}</button>
          </section>
        ) : null}
        {latest && <Done key={latest.version} v={latest} old={isNew} lines={changeLines(latest.changes, names)} onPast={() => setPast(true)} />}
      </div>
      {past && <History list={list} onClose={() => setPast(false)} />}
    </div>
  );
}

/** 確定した版の番号と日時、LINE用の文面 */
function Done({ v, old, lines, onPast }: { v: Saved; old: boolean; lines: ChangeLine[]; onPast: () => void }) {
  const say = useSay();
  const [text, setText] = useState(v.lineText);
  return (
    <section className="card col">
      <div className="row"><img src="/flower.png" alt="" width={44} /><div className="grow"><h2>{old ? '今、従業員に見えている版' : '確定しました'}</h2><p><strong>第{v.version}版</strong>　{stampJst(v.publishedAt)} 登録　{v.publishedBy}さん</p></div></div>
      {v.version > 1 && <details open={!old && lines.length <= 12}><summary className="sum">第{v.version - 1}版から変わったところ　{lines.length}件</summary><Changes lines={lines} /></details>}
      {text && <><label className="f">グループLINEに貼る文面（直してからコピーできます）<textarea rows={Math.min(14, text.split('\n').length + 1)} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <button type="button" className={`btn big${old ? ' sub' : ''}`} onClick={async () => ((await copyText(text)) ? say('コピーしました') : say('コピーできませんでした。文面を長押しして選んでください', true))}><Icon n="copy" />文面をコピーする</button></>}
      <button type="button" className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={onPast}>これまでの版を見る</button>
    </section>
  );
}

const KIND_PILL: Record<string, string> = { 追加: 'done', 中止: 'gray', 担当: '', 時間: 'info', 日にち: 'info', 内容: 'gray', 勤務: 'warn' };

function Changes({ lines }: { lines: ChangeLine[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, 10);
  return (
    <div>
      <ul className="changes">
        {shown.map((l) => (
          <li key={l.key}><span className={`pill ${KIND_PILL[l.kind] ?? ''}`}>{l.kind}</span><span><strong>{mdw(l.date)}</strong>　{l.who}<br />
            {l.before ? <s>{l.before}</s> : <span className="mut">なし</span>} <span aria-hidden>→</span><span className="vh">から</span> {l.after ? <b className="to">{l.after}</b> : <span className="mut">なし</span>}</span></li>
        ))}
      </ul>
      {lines.length > 10 && <button type="button" className="btn quiet" onClick={() => setAll(!all)}>{all ? '少なくする' : `ほか${lines.length - 10}件も見る`}</button>}
    </div>
  );
}

function History({ list, onClose }: { list: Saved[]; onClose: () => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  return (
    <Modal title={`${jpMonth(s.month)}のこれまでの版`} onClose={onClose}>
      <p className="mut">前の版に戻すと、作成中の表がその内容になります。従業員の画面は、もう一度確定するまで変わりません。</p>
      {list.map((h, i) => (
        <div key={h.version} className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
          <div className="grow"><strong>第{h.version}版</strong>　{stampJst(h.publishedAt)}　{h.publishedBy}さん<br /><span className="mut">{h.version === 1 ? '最初の確定' : `${h.changes.length}件の変更`}{h.reason && `・${h.reason}`}</span>
            {h.lineText && <details><summary className="mut" style={{ cursor: 'pointer' }}>LINEの文面</summary><div className="linebox">{h.lineText}</div></details>}</div>
          <button type="button" className="btn sub" disabled={busy} onClick={() => void run(async () => { await s.flush(); await call('/api/admin/month', { action: 'restore', month: s.month, version: h.version }); await s.reload(); onClose(); }, `第${h.version}版の内容に戻しました`)}>{i === 0 ? 'この版の内容に戻す（手直しを消す）' : 'この版に戻す'}</button>
        </div>
      ))}
    </Modal>
  );
}
