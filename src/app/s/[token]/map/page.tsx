'use client';
import { useMemo, useState } from 'react';
import { CountBars, MapView, dayRows, visitPins, type Pin } from '@/components/VisitMap';
import { useStaff } from '@/components/staff';
import { Icon } from '@/components/ui';
import { addDays, jpDate, monthOf } from '@/lib/time';

export default function Page() {
  const { view, date, setDate, me } = useStaff();
  const [only, setOnly] = useState<string | null>(me);
  const [picked, setPicked] = useState<Pin | null>(null);
  const rows = useMemo(() => dayRows(view.docs[monthOf(date)]?.visits.filter((v) => v.date === date) ?? [], view.names), [view, date]);
  const shown = only && rows.some((r) => r.id === only) ? only : null;
  const { pins, missing } = useMemo(() => {
    const r = visitPins(rows, view.names, view.places, shown);
    const st: Pin[] = view.station.lat !== null && view.station.lng !== null ? [{ key: 'st', lat: view.station.lat, lng: view.station.lng, color: '', big: '', tip: view.station.name, kind: 'station' }] : [];
    return { pins: [...st, ...r.pins], missing: r.missing };
  }, [rows, view, shown]);
  return (
    <main className="staff wide">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <button type="button" className="btn icon" aria-label="前の日" onClick={() => setDate(addDays(date, -1))}><Icon n="left" /></button>
        <strong style={{ fontSize: 18 }}>{jpDate(date)}</strong>
        <button type="button" className="btn icon" aria-label="次の日" onClick={() => setDate(addDays(date, 1))}><Icon n="right" /></button>
      </div>
      <MapView pins={pins} onPick={setPicked} />
      {picked && picked.kind === 'visit' && <section className="card row"><strong className="grow">{picked.tip}</strong><a className="btn sub" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${picked.lat},${picked.lng}`}>地図アプリで開く</a></section>}
      <p className="mut">ピンの色は職員、番号は回る順です。ピンは町の中心あたりに立っていることがあります。{missing.length > 0 && `この日の${missing.length}名は、地図の場所がまだありません。`}</p>
      <section className="card"><h2 style={{ marginBottom: 6 }}>この日の訪問</h2><CountBars rows={rows} only={shown} onPick={setOnly} />{shown && <button type="button" className="btn quiet" onClick={() => setOnly(null)}>全員を出す</button>}</section>
    </main>
  );
}
