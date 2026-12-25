'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useStore } from '@/components/admin/store';
import { CountBars, MapView, dayRows, visitPins, type Pin } from '@/components/VisitMap';
import { Icon, Seg, call, useBusy } from '@/components/ui';
import { surnameInitial } from '@/lib/names';
import { addDays, jpDate, monthOf } from '@/lib/time';

export default function Page() {
  const s = useStore();
  const { ctx, names, clients, staff, settings } = s;
  const [date, setDate] = useState(() => {
    // 開いたときにピンが見えるよう、訪問のある日から始める
    const from = monthOf(s.today) === s.month ? s.today : `${s.month}-01`;
    const days = (ctx.docs[s.month]?.visits ?? []).filter((v) => v.kind === 'visit' && v.staffId && v.date >= from).map((v) => v.date).sort();
    return days[0] ?? from;
  });
  const [only, setOnly] = useState<string | null>(null);
  const [homes, setHomes] = useState(true);
  const [fix, setFix] = useState(false);
  const [who, setWho] = useState<'day' | 'all' | null>(null);
  const [, run] = useBusy();
  const go = (d: string) => {
    if (!d) return;
    setDate(d);
    if (monthOf(d) !== s.month) s.setMonth(monthOf(d));
  };
  const places = useMemo(() => Object.fromEntries(clients.filter((c) => c.lat !== null && c.lng !== null).map((c) => [c.id, { lat: c.lat!, lng: c.lng! }])), [clients]);
  const rows = useMemo(() => dayRows(ctx.docs[monthOf(date)]?.visits.filter((v) => v.date === date) ?? [], names), [ctx.docs, date, names]);
  // 訪問のない日は、利用者様全員の場所を出す
  const all = (who ?? (rows.length ? 'day' : 'all')) === 'all';
  const { pins, missing } = useMemo(() => {
    const r = visitPins(rows, names, places, only, fix);
    const extra: Pin[] = [];
    if (homes) for (const x of staff) if (x.homeLat !== null && x.homeLng !== null && (only ? only === x.id : rows.some((q) => q.id === x.id))) extra.push({ key: `h${x.id}`, lat: x.homeLat, lng: x.homeLng, color: x.color, big: surnameInitial(x.short), tip: `${x.short}さんの自宅`, kind: 'home' });
    if (settings.stationLat !== null && settings.stationLng !== null) extra.push({ key: 'st', lat: settings.stationLat, lng: settings.stationLng, color: '', big: '', tip: settings.stationName, kind: 'station' });
    if (all) return { pins: [...extra, ...clients.filter((c) => places[c.id]).map((c): Pin => ({ key: c.id, ...places[c.id], color: '#C21A4B', big: surnameInitial(c.name), tip: `${c.name}様　${c.address}`, kind: 'visit', ...(fix ? { dragId: c.id } : {}) }))], missing: [] };
    return { pins: [...extra, ...r.pins], missing: r.missing };
  }, [all, clients, rows, names, places, only, fix, homes, staff, settings]);
  const noPlace = clients.filter((c) => !places[c.id]);
  const lost = noPlace.filter((c) => c.address);

  const drag = (id: string, lat: number, lng: number) => {
    s.setPlaces([{ id, lat, lng }]);
    void run(() => call('/api/admin/entity', { pins: [{ id, lat, lng }] }, 'PUT'), `${names.clients[id]?.name}様の場所を直しました`);
  };
  const nextDay = Object.values(ctx.docs).flatMap((d) => d.visits).filter((v) => v.kind === 'visit' && v.staffId && v.date > date).reduce((m, v) => (!m || v.date < m ? v.date : m), '');
  const { finding } = s;
  const note = finding.total > 0 ? <>住所から場所を探しています　{finding.done} / {finding.total}</>
    : finding.failed ? <>住所の検索につながりませんでした<button type="button" className="btn sub" onClick={s.findAgain}>もう一度探す</button></>
    : all && !clients.some((c) => places[c.id]) ? <>地図に出せる利用者様がまだいません<Link className="btn sub" href="/admin/list">名簿で住所を入れる</Link></>
    : !rows.length ? <>この日の訪問はまだありません{all ? '。利用者様を全員出しています' : ''}{nextDay && <button type="button" className="btn sub" onClick={() => go(nextDay)}>次の訪問日（{jpDate(nextDay)}）へ</button>}</>
    : null;

  return (
    <>
      <div className="row">
        <h1>訪問マップ</h1><div className="grow" />
        <button type="button" className="btn icon" aria-label="前の日" onClick={() => go(addDays(date, -1))}><Icon n="left" /></button>
        <input type="date" aria-label="日付" value={date} style={{ width: 170 }} onChange={(e) => go(e.target.value)} />
        <button type="button" className="btn icon" aria-label="次の日" onClick={() => go(addDays(date, 1))}><Icon n="right" /></button>
      </div>
      <div className="split">
        <section className="card col grow">
          <div className="row"><strong style={{ fontSize: 18 }}>{jpDate(date)}</strong><Seg label="地図に出す方" value={all ? 'all' : 'day'} onChange={setWho} options={[['day', 'この日の訪問'], ['all', '利用者様 全員']]} /><div className="grow" />
            <label className="check"><input type="checkbox" checked={homes} onChange={(e) => setHomes(e.target.checked)} />職員の自宅も出す</label>
            <label className="check"><input type="checkbox" checked={fix} onChange={(e) => setFix(e.target.checked)} />ピンの場所を直す</label></div>
          <MapView pins={pins} onDrag={fix ? drag : undefined} note={note} />
          <p className="mut">{fix ? 'ピンをつかんで、正しい場所へ動かしてください。' : all ? 'ピンの文字は、利用者様の名字の頭の字です。住所が町名までの方は、町の中心あたりに立ちます。' : 'ピンの色は職員、番号は回る順です。住所が町名までの方は、町の中心あたりに立ちます。'}</p>
          {missing.length > 0 && <p><span className="mark" style={{ display: 'inline-block', marginRight: 6 }}>!</span>この日の{missing.length}名は、地図の場所がまだありません（{missing.slice(0, 6).map((id) => names.clients[id]?.name).join('・')}{missing.length > 6 ? ' ほか' : ''}）</p>}
        </section>
        <aside>
          <section className="card"><h2 style={{ fontSize: 18, marginBottom: 8 }}>職員ごとの件数</h2><CountBars rows={rows} only={only} onPick={setOnly} />{only && <button type="button" className="btn quiet" onClick={() => setOnly(null)}>全員を出す</button>}</section>
          {noPlace.length > 0 && <section className="card col tight"><h2 style={{ fontSize: 18 }}>場所がまだの利用者様　{noPlace.length}名</h2>
            {finding.total > 0 ? <p>住所から探しています　{finding.done} / {finding.total}</p> : lost.length > 0 && <>
              <p>{lost.slice(0, 8).map((c) => `${c.name}（${c.address}）`).join('、')}{lost.length > 8 ? ' ほか' : ''}は、住所から場所が見つかりませんでした。「名簿」で住所を確かめてください。</p>
              <button type="button" className="btn sub" onClick={s.findAgain}>もう一度探す</button></>}
            {noPlace.length > lost.length && <p className="mut">{noPlace.length - lost.length}名は住所がまだです。「名簿」で入れてください。</p>}</section>}
        </aside>
      </div>
    </>
  );
}
