'use client';
import { useMemo, useState } from 'react';
import { useStore } from '@/components/admin/store';
import { CountBars, MapView, dayRows, visitPins, type Pin } from '@/components/VisitMap';
import { Icon, call, useBusy, useSay } from '@/components/ui';
import { surnameInitial } from '@/lib/names';
import { addDays, jpDate, monthOf } from '@/lib/time';

export default function Page() {
  const s = useStore();
  const say = useSay();
  const { ctx, names, clients, staff, settings } = s;
  const [date, setDate] = useState(monthOf(s.today) === s.month ? s.today : `${s.month}-01`);
  const [only, setOnly] = useState<string | null>(null);
  const [homes, setHomes] = useState(true);
  const [fix, setFix] = useState(false);
  const [moved, setMoved] = useState<Record<string, { lat: number; lng: number }>>({});
  const [busy, run] = useBusy();
  const [progress, setProgress] = useState('');
  const go = (d: string) => {
    if (!d) return;
    setDate(d);
    if (monthOf(d) !== s.month) s.setMonth(monthOf(d));
  };
  const places = useMemo(() => ({ ...Object.fromEntries(clients.filter((c) => c.lat !== null && c.lng !== null).map((c) => [c.id, { lat: c.lat!, lng: c.lng! }])), ...moved }), [clients, moved]);
  const rows = useMemo(() => dayRows(ctx.docs[monthOf(date)]?.visits.filter((v) => v.date === date) ?? [], names), [ctx.docs, date, names]);
  const { pins, missing } = useMemo(() => {
    const r = visitPins(rows, names, places, only, fix);
    const extra: Pin[] = [];
    if (homes) for (const x of staff) if (x.homeLat !== null && x.homeLng !== null && (only ? only === x.id : rows.some((q) => q.id === x.id))) extra.push({ key: `h${x.id}`, lat: x.homeLat, lng: x.homeLng, color: x.color, big: surnameInitial(x.short), tip: `${x.short}さんの自宅`, kind: 'home' });
    if (settings.stationLat !== null && settings.stationLng !== null) extra.push({ key: 'st', lat: settings.stationLat, lng: settings.stationLng, color: '', big: '', tip: settings.stationName, kind: 'station' });
    return { pins: [...extra, ...r.pins], missing: r.missing };
  }, [rows, names, places, only, fix, homes, staff, settings]);
  const noPlace = clients.filter((c) => !places[c.id]);
  const search = noPlace.filter((c) => c.address);

  const drag = (id: string, lat: number, lng: number) => {
    setMoved({ ...moved, [id]: { lat, lng } });
    void run(() => call('/api/admin/entity', { pins: [{ id, lat, lng }] }, 'PUT'), `${names.clients[id]?.name}様の場所を直しました`);
  };
  const find = () => run(async () => {
    const got: { id: string; lat: number; lng: number }[] = [];
    const cache = new Map<string, { lat: number; lng: number } | null>();
    let i = 0;
    for (const c of search) {
      setProgress(`${++i} / ${search.length}`);
      if (!cache.has(c.address)) cache.set(c.address, (await call<{ found: { lat: number; lng: number } | null }>(`/api/admin/geocode?q=${encodeURIComponent(c.address)}`)).found);
      const f = cache.get(c.address);
      if (f) got.push({ id: c.id, lat: f.lat, lng: f.lng });
    }
    if (got.length) await call('/api/admin/entity', { pins: got }, 'PUT');
    await s.reload();
    say(`${got.length}名の場所が見つかりました${search.length > got.length ? `。${search.length - got.length}名は見つかりません` : ''}`);
  }).then(() => setProgress(''));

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
          <div className="row"><strong style={{ fontSize: 18 }}>{jpDate(date)}</strong><div className="grow" />
            <label className="check"><input type="checkbox" checked={homes} onChange={(e) => setHomes(e.target.checked)} />職員の自宅も出す</label>
            <label className="check"><input type="checkbox" checked={fix} onChange={(e) => setFix(e.target.checked)} />ピンの場所を直す</label></div>
          <MapView pins={pins} onDrag={fix ? drag : undefined} />
          <p className="mut">{fix ? 'ピンをつかんで、正しい場所へ動かしてください。' : 'ピンの色は職員、番号は回る順です。住所が町名までの方は、町の中心あたりに立ちます。'}</p>
          {missing.length > 0 && <p><span className="mark" style={{ display: 'inline-block', marginRight: 6 }}>!</span>この日の{missing.length}名は、地図の場所がまだありません（{missing.slice(0, 6).map((id) => names.clients[id]?.name).join('・')}{missing.length > 6 ? ' ほか' : ''}）</p>}
        </section>
        <aside>
          <section className="card"><h2 style={{ fontSize: 18, marginBottom: 8 }}>職員ごとの件数</h2><CountBars rows={rows} only={only} onPick={setOnly} />{only && <button type="button" className="btn quiet" onClick={() => setOnly(null)}>全員を出す</button>}</section>
          {noPlace.length > 0 && <section className="card col tight"><h2 style={{ fontSize: 18 }}>場所がまだの利用者様　{noPlace.length}名</h2>
            {search.length > 0 && <button type="button" className="btn" disabled={busy} onClick={() => void find()}>{progress ? `探しています ${progress}` : `住所から探す（${search.length}名）`}</button>}
            {noPlace.length > search.length && <p className="mut">{noPlace.length - search.length}名は住所がまだです。「名簿」で入れてください。</p>}</section>}
        </aside>
      </div>
    </>
  );
}
