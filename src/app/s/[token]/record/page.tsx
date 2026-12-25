'use client';
import { useEffect, useMemo, useState } from 'react';
import { RecordForm } from '@/components/RecordForm';
import { MapView, dayRows, visitPins, type Pin } from '@/components/VisitMap';
import { homeOf, useStaff } from '@/components/staff';
import { Icon, Loading, call, errText, useBusy } from '@/components/ui';
import { KIND_LABEL } from '@/lib/defaults';
import type { StaffRecordView } from '@/lib/staffView';
import { addDays, hm, jpDate, monthOf } from '@/lib/time';

interface Spot { lat: number; lng: number }

export default function Page() {
  const { token, view, date: shared, setDate, me, chooseMe } = useStaff();
  const date = shared > view.today ? view.today : shared;
  const [data, setData] = useState<StaffRecordView | null>(null);
  const [n, setN] = useState(0);
  const [busy, run] = useBusy();
  const [home, setHome] = useState<Spot | null>(null);
  const [homeNote, setHomeNote] = useState('');
  const url = `/api/s/${encodeURIComponent(token)}/record`;
  useEffect(() => {
    if (!me) return;
    let dead = false;
    setData(null);
    void run(async () => {
      const r = await call<StaffRecordView>(`${url}?staff=${encodeURIComponent(me)}&date=${date}`);
      if (!dead) setData(r);
    });
    return () => {
      dead = true;
    };
  }, [url, me, date, n, run]);
  // 自宅は、本人用リンクを開いた端末で、本人の名前を選んでいるときだけ受け取る
  useEffect(() => {
    setHome(null);
    setHomeNote('');
    if (!me) return;
    let dead = false;
    const key = homeOf(me);
    if (!key) return setHomeNote('ご自宅の印は、管理者から届く「本人用リンク」を一度開いた端末にだけ出ます。なくても記録できます。');
    void call<{ home: Spot | null }>(`/api/s/${encodeURIComponent(token)}/home`, { staffId: me, key }).then((r) => {
      if (dead) return;
      setHome(r.home);
      if (!r.home) setHomeNote('ご自宅の場所は、まだ名簿に入っていません。');
    }).catch((e) => !dead && setHomeNote(errText(e)));
    return () => {
      dead = true;
    };
  }, [me, token]);

  const mine = useMemo(() => (view.docs[monthOf(date)]?.visits ?? []).filter((v) => v.date === date && v.staffId === me && v.kind !== 'off' && v.kind !== 'free').sort((a, b) => a.start - b.start), [view, date, me]);
  const { pins, line } = useMemo(() => {
    const r = visitPins(dayRows(mine, view.names), view.names, view.places, null);
    const places: Pin[] = [];
    if (view.station.lat !== null && view.station.lng !== null) places.push({ key: 'st', lat: view.station.lat, lng: view.station.lng, color: '', big: '', tip: view.station.name, kind: 'station' });
    if (home) places.push({ key: 'home', ...home, color: '', big: '', tip: '自宅', kind: 'home' });
    const stops = r.pins.map((p): [number, number] => [p.lat, p.lng]);
    const ends: [number, number][] = home && stops.length ? [[home.lat, home.lng]] : [];
    return { pins: [...places, ...r.pins], line: [...ends, ...stops, ...ends] };
  }, [mine, view, home]);
  const visits = mine.filter((v) => v.kind === 'visit');
  const today = date === view.today;

  return (
    <main className="staff">
      <div className="row" style={{ flexWrap: 'nowrap' }}><div className="grow"><h1>{today ? '今日の予実記録' : 'この日の予実記録'}</h1><p className="mut">{jpDate(date)}　おつかれさまです。予定のとおりだったか、車でどう動いたかを残します。</p></div><img src="/flower.png" alt="" width={56} /></div>
      <div className="row" style={{ justifyContent: 'space-between' }}><button type="button" className="btn quiet" onClick={() => setDate(addDays(date, -1))}><Icon n="left" size={18} />前の日</button>{date < view.today && <button type="button" className="btn quiet" onClick={() => setDate(addDays(date, 1))}>次の日<Icon n="right" size={18} /></button>}</div>
      {!me ? <section className="card col"><p>はじめに、お名前を選んでください。</p><button type="button" className="btn big" onClick={chooseMe}>お名前を選ぶ</button></section> : !data ? <Loading /> : <>
        {data.record && <p className="pill done" style={{ alignSelf: 'flex-start' }}><Icon n="check" size={16} />記録ずみです。書き直すこともできます</p>}
        <section className="card col tight"><h2>予定</h2>
          {mine.length ? <ol className="planlist">{mine.map((v) => <li key={v.id}>{v.kind === 'visit' ? <i>{visits.indexOf(v) + 1}</i> : <i className="o" />}<b className="num">{hm(v.start)}</b><span>{v.kind === 'visit' ? `${view.names.clients[v.clientId ?? '']?.name ?? ''}様` : v.title || KIND_LABEL[v.kind]}</span></li>)}</ol> : <p className="mut">この日の予定はありません。</p>}
        </section>
        <RecordForm key={`${me}${date}${n}`} initial={data.record} route={data.route} lastMeter={data.lastMeter?.end} vehicles={data.vehicles} defaultVehicle={data.vehicles.find((v) => v.staffId === me)?.id ?? ''} busy={busy}
          map={<>{pins.length > 0 && <MapView small pins={pins} line={line} />}<p className="mut">{pins.length > 0 && visits.length > 0 && '番号は予定の順です。点線は順番を結んだもので、実際の道ではありません。'}{homeNote}</p></>}
          onSave={(r) => void run(async () => { await call(url, { staffId: me, date, data: r }); setN((x) => x + 1); scrollTo({ top: 0, behavior: 'smooth' }); }, '記録しました。おつかれさまでした')} />
      </>}
    </main>
  );
}
