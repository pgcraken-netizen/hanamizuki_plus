'use client';
import { useEffect, useState } from 'react';
import { RecordForm } from '@/components/RecordForm';
import { useStaff } from '@/components/staff';
import { Icon, Loading, call, useBusy } from '@/components/ui';
import type { StaffRecordView } from '@/lib/staffView';
import { addDays, jpDate } from '@/lib/time';

export default function Page() {
  const { token, view, date: shared, setDate, me, chooseMe } = useStaff();
  const date = shared > view.today ? view.today : shared;
  const [data, setData] = useState<StaffRecordView | null>(null);
  const [n, setN] = useState(0);
  const [busy, run] = useBusy();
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
  return (
    <main className="staff">
      <div className="row" style={{ flexWrap: 'nowrap' }}><div className="grow"><h1>{date === view.today ? '今日の記入' : 'この日の記入'}</h1><p className="mut">{jpDate(date)}　おつかれさまです</p></div><img src="/flower.png" alt="" width={56} /></div>
      <div className="row" style={{ justifyContent: 'space-between' }}><button type="button" className="btn quiet" onClick={() => setDate(addDays(date, -1))}><Icon n="left" size={18} />前の日</button>{date < view.today && <button type="button" className="btn quiet" onClick={() => setDate(addDays(date, 1))}>次の日<Icon n="right" size={18} /></button>}</div>
      {!me ? <section className="card col"><p>はじめに、お名前を選んでください。</p><button type="button" className="btn big" onClick={chooseMe}>お名前を選ぶ</button></section> : !data ? <Loading /> : <>
        {data.record && <p className="pill done" style={{ alignSelf: 'flex-start' }}><Icon n="check" size={16} />記入ずみです。書き直すこともできます</p>}
        <RecordForm key={`${me}${date}${n}`} initial={data.record} route={data.route} lastMeter={data.lastMeter?.end} vehicles={data.vehicles} defaultVehicle={data.vehicles.find((v) => v.staffId === me)?.id ?? ''} busy={busy}
          onSave={(r) => void run(async () => { await call(url, { staffId: me, date, data: r }); setN((x) => x + 1); scrollTo({ top: 0, behavior: 'smooth' }); }, '記入できました。おつかれさまでした')} />
      </>}
    </main>
  );
}
