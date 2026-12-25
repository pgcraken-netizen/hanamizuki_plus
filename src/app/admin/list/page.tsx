'use client';
import { useMemo, useState } from 'react';
import { ImportKoutei } from '@/components/admin/ImportKoutei';
import { ImportRoster } from '@/components/admin/ImportRoster';
import { CarForm, ClientForm, FREQ, LIC, StaffForm, useSaveEntity } from '@/components/admin/PeopleForms';
import { useStore } from '@/components/admin/store';
import { Icon, Seg } from '@/components/ui';
import { emptyClient, emptyStaff, emptyVehicle } from '@/lib/defaults';
import { isActive } from '@/lib/engine';
import { newId } from '@/lib/names';
import { WD, stampJst } from '@/lib/time';
import type { Client, Staff, Vehicle } from '@/lib/types';

type Tab = 'clients' | 'staff' | 'vehicles';
export default function Page() {
  const s = useStore();
  const [busy, save] = useSaveEntity();
  const [tab, setTab] = useState<Tab>('clients');
  const [find, setFind] = useState('');
  const [past, setPast] = useState(false);
  const [staff, setStaff] = useState<Staff | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [car, setCar] = useState<Vehicle | null>(null);
  const [load, setLoad] = useState<'roster' | 'weeks' | null>(null);
  const live = (p: Staff | Client) => past || !p.endDate || p.endDate >= s.today;
  const match = (n: string, more = '') => !find.trim() || `${n}${more}`.includes(find.trim());
  const maxSort = (l: { sort: number }[]) => Math.max(0, ...l.map((x) => x.sort)) + 1;
  const compat = useMemo(() => {
    const out: Record<string, { ok: number; at: string }> = {};
    for (const m of Object.keys(s.ctx.docs).sort()) for (const [id, c] of Object.entries(s.ctx.docs[m].compat)) out[id] = { ok: s.staff.filter((x) => c.ok[x.id] === 'ok' && isActive(x, s.today)).length, at: c.at };
    return out;
  }, [s.ctx.docs, s.staff, s.today]);
  return (
    <>
      <div className="row"><h1>名簿</h1><div className="grow" /><Seg label="名簿の種類" value={tab} onChange={setTab} options={[['clients', '利用者様'], ['staff', '職員'], ['vehicles', '車']]} /></div>
      <section className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          {tab !== 'vehicles' && <><input type="search" aria-label="名簿を探す" placeholder="お名前や住所で探す" style={{ width: 240 }} value={find} onChange={(e) => setFind(e.target.value)} />
            <label className="check"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} />終了した方も出す</label></>}
          <div className="grow" />
          <button type="button" className="btn sub" onClick={() => setLoad('roster')}><Icon n="table" size={18} />過去のExcelから読み込む</button>
          <button type="button" className="btn" onClick={() => (tab === 'staff' ? setStaff(emptyStaff(newId('s'), maxSort(s.staff))) : tab === 'clients' ? setClient(emptyClient(newId('c'), maxSort(s.clients))) : setCar(emptyVehicle(newId('car'))))}><Icon n="plus" size={18} w={2.4} />追加</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          {tab === 'staff' && <table className="table"><thead><tr><th>お名前</th><th>資格</th><th>働き方</th><th>勤務の曜日</th><th>勤務の時間</th><th>車</th><th /></tr></thead><tbody>
            {s.staff.filter((x) => live(x) && match(x.name)).map((x) => <tr key={x.id} className="click" onClick={() => setStaff(x)}><td><span className="row" style={{ flexWrap: 'nowrap' }}><span className="dot" style={{ background: x.color }} /><strong>{x.name}</strong></span></td><td>{LIC[x.license]}</td><td>{x.employment}</td><td>{x.workdays.map((d) => WD[d]).join('・')}</td><td>{x.workFrom}〜{x.workTo}</td><td>{s.vehicles.find((v) => v.id === x.vehicleId)?.number || x.transport}</td><td><Period2 p={x} today={s.today} /><Edit name={x.name} on={() => setStaff(x)} /></td></tr>)}</tbody></table>}
          {tab === 'clients' && <table className="table"><thead><tr><th>お名前</th><th>住所</th><th>訪問の条件</th><th>相性</th><th /></tr></thead><tbody>
            {s.clients.filter((x) => live(x) && match(x.name, x.address)).map((x) => <tr key={x.id} className="click" onClick={() => setClient(x)}><td><strong>{x.name}</strong>様</td><td>{x.address || <span className="mut">まだ</span>}{x.address && x.lat === null && <span className="mut">（地図まだ）</span>}</td><td className="small">{x.rules.map((r, i) => <div key={i}>{WD[r.weekday]} {r.start} {r.minutes}分 {LIC[r.license]}{r.frequency !== 'weekly' ? ` ${FREQ[r.frequency]}` : ''}{r.people > 1 ? ` ${r.people}名` : ''}</div>)}</td><td className="small">{compat[x.id] ? <>○ {compat[x.id].ok}人{compat[x.id].ok === 1 && <><br /><span className="pill warn">交代要員がいません</span></>}<br /><span className="mut">{stampJst(compat[x.id].at)}確認</span></> : <span className="mut">まだ</span>}</td><td><Period2 p={x} today={s.today} /><Edit name={x.name} on={() => setClient(x)} /></td></tr>)}</tbody></table>}
          {tab === 'vehicles' && <table className="table"><thead><tr><th>番号</th><th>車両No.</th><th>おもに使う人</th><th /></tr></thead><tbody>
            {s.vehicles.map((x) => <tr key={x.id} className="click" onClick={() => setCar(x)}><td>{x.number}</td><td>{x.plate}</td><td>{s.staff.find((p) => p.id === x.staffId)?.short}</td><td>{!x.active && <span className="pill gray">使っていない</span>}<Edit name={x.number} on={() => setCar(x)} /></td></tr>)}</tbody></table>}
        </div>
      </section>
      {load === 'roster' && <ImportRoster start={tab} onClose={() => setLoad(null)} onNext={() => setLoad('weeks')} />}
      {load === 'weeks' && <ImportKoutei onClose={() => setLoad(null)} />}
      {staff && <StaffForm value={staff} busy={busy} onClose={() => setStaff(null)} onSave={(v) => save('staff', v, () => setStaff(null))} />}
      {client && <ClientForm value={client} busy={busy} onClose={() => setClient(null)} onSave={(v) => save('clients', v, () => setClient(null))} />}
      {car && <CarForm value={car} busy={busy} onClose={() => setCar(null)} onSave={(v) => save('vehicles', v, () => setCar(null))} />}
    </>
  );
}

const Edit = ({ name, on }: { name: string; on: () => void }) => <button type="button" className="btn quiet" aria-label={`${name}を直す`} onClick={(e) => { e.stopPropagation(); on(); }}><Icon n="pen" size={18} /></button>;
const Period2 = ({ p, today }: { p: Staff | Client; today: string }) => (isActive(p, today) ? null : <span className="pill gray">{p.endDate && p.endDate < today ? '終了' : p.startDate > today ? 'これから' : 'お休み中'}</span>);
