'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@/components/admin/store';
import { Icon, Modal, Seg, call, useBusy, useSay } from '@/components/ui';
import { emptyClient, emptyStaff, emptyVehicle } from '@/lib/defaults';
import { isActive } from '@/lib/engine';
import { newId } from '@/lib/names';
import { WD, stampJst } from '@/lib/time';
import type { Client, Period, Staff, Vehicle, VisitRule } from '@/lib/types';

type Tab = 'clients' | 'staff' | 'vehicles';
const FREQ: Record<VisitRule['frequency'], string> = { weekly: '毎週', biweekly: '隔週', monthly: '月1回', bimonthly: '2か月に1回' };
const LIC: Record<VisitRule['license'], string> = { Ns: '看護師', OT: '作業療法士', any: 'どちらでも' };

export default function Page() {
  const s = useStore();
  const say = useSay();
  const [busy, run] = useBusy();
  const [tab, setTab] = useState<Tab>('clients');
  const [find, setFind] = useState('');
  const [past, setPast] = useState(false);
  const [staff, setStaff] = useState<Staff | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [car, setCar] = useState<Vehicle | null>(null);
  const live = (p: Staff | Client) => past || !p.endDate || p.endDate >= s.today;
  const match = (n: string, more = '') => !find.trim() || `${n}${more}`.includes(find.trim());
  const maxSort = (l: { sort: number }[]) => Math.max(0, ...l.map((x) => x.sort)) + 1;
  const compat = useMemo(() => {
    const out: Record<string, { ok: number; at: string }> = {};
    for (const m of Object.keys(s.ctx.docs).sort()) for (const [id, c] of Object.entries(s.ctx.docs[m].compat)) out[id] = { ok: s.staff.filter((x) => c.ok[x.id] === 'ok' && isActive(x, s.today)).length, at: c.at };
    return out;
  }, [s.ctx.docs, s.staff, s.today]);
  const save = (kind: Tab, data: Staff | Client | Vehicle, close: () => void) => run(async () => {
    await s.flush();
    const r = await call<{ months: string[] }>('/api/admin/entity', { kind, data });
    await s.reload();
    close();
    say(r.months.length ? `保存しました。${r.months.map((m) => `${Number(m.slice(5))}月`).join('・')}の作成中の表も直しました` : '保存しました');
  });

  return (
    <>
      <div className="row"><h1>名簿</h1><div className="grow" /><Seg label="名簿の種類" value={tab} onChange={setTab} options={[['clients', '利用者様'], ['staff', '職員'], ['vehicles', '車']]} /></div>
      <section className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          {tab !== 'vehicles' && <><input type="search" aria-label="名簿を探す" placeholder="お名前や住所で探す" style={{ width: 240 }} value={find} onChange={(e) => setFind(e.target.value)} />
            <label className="check"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} />終了した方も出す</label></>}
          <div className="grow" />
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
      {staff && <StaffForm value={staff} busy={busy} onClose={() => setStaff(null)} onSave={(v) => save('staff', v, () => setStaff(null))} />}
      {client && <ClientForm value={client} busy={busy} onClose={() => setClient(null)} onSave={(v) => save('clients', v, () => setClient(null))} />}
      {car && <CarForm value={car} busy={busy} onClose={() => setCar(null)} onSave={(v) => save('vehicles', v, () => setCar(null))} />}
    </>
  );
}

const Edit = ({ name, on }: { name: string; on: () => void }) => <button type="button" className="btn quiet" aria-label={`${name}を直す`} onClick={(e) => { e.stopPropagation(); on(); }}><Icon n="pen" size={18} /></button>;
const Period2 = ({ p, today }: { p: Staff | Client; today: string }) => (isActive(p, today) ? null : <span className="pill gray">{p.endDate && p.endDate < today ? '終了' : p.startDate > today ? 'これから' : 'お休み中'}</span>);

function useForm<T>(value: T) {
  const [v, setV] = useState(value);
  return [v, (p: Partial<T>) => setV((o) => ({ ...o, ...p }))] as const;
}

function Terms({ v, set, words }: { v: Staff | Client; set: (p: { startDate?: string; endDate?: string; leaves?: Period[] }) => void; words: [string, string] }) {
  const leave = (i: number, p: Partial<Period>) => set({ leaves: v.leaves.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  return (
    <>
      <div className="grid2"><label className="f">{words[0]}<input type="date" value={v.startDate} onChange={(e) => set({ startDate: e.target.value })} /></label><label className="f">{words[1]}<input type="date" value={v.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label></div>
      <div className="col tight"><strong className="small">お休みの期間</strong>
        {v.leaves.map((l, i) => <div key={i} className="row"><input type="date" aria-label="お休みの始まり" style={{ width: 160 }} value={l.from} onChange={(e) => leave(i, { from: e.target.value })} />〜<input type="date" aria-label="お休みの終わり" style={{ width: 160 }} value={l.to} onChange={(e) => leave(i, { to: e.target.value })} /><input type="text" className="grow" aria-label="お休みの理由" placeholder="理由（自由に書けます）" style={{ minWidth: 140 }} value={l.note} onChange={(e) => leave(i, { note: e.target.value })} /><button type="button" className="btn icon" aria-label="この期間を消す" onClick={() => set({ leaves: v.leaves.filter((_, k) => k !== i) })}><Icon n="x" size={18} /></button></div>)}
        <button type="button" className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => set({ leaves: [...v.leaves, { from: '', to: '', note: '' }] })}><Icon n="plus" size={18} />お休みの期間を足す</button></div>
      <p className="mut">終わる日を入れておけば、過去の表はそのまま残ります。消す必要はありません。</p>
    </>
  );
}

const Aliases = ({ v, set }: { v: string[]; set: (a: string[]) => void }) => <label className="f">別の書き方（読点で区切る）<input type="text" defaultValue={v.join('、')} onBlur={(e) => set(e.target.value.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))} placeholder="行程表Excelで名前の書き方が違うとき" /></label>;

function useFind(address: string, set: (lat: number, lng: number) => void) {
  const [busy, run] = useBusy();
  const say = useSay();
  return <button type="button" className="btn sub" disabled={busy || !address.trim()} onClick={() => void run(async () => {
    const { found } = await call<{ found: { lat: number; lng: number; title: string } | null }>(`/api/admin/geocode?q=${encodeURIComponent(address)}`);
    if (!found) return say('この住所は地図で見つかりませんでした', true);
    set(found.lat, found.lng);
    say(`「${found.title}」で見つかりました。保存すると地図に出ます`);
  })}>地図で探す</button>;
}

function StaffForm({ value, busy, onSave, onClose }: { value: Staff; busy: boolean; onSave: (v: Staff) => void; onClose: () => void }) {
  const { vehicles } = useStore();
  const [v, set] = useForm(value);
  const search = useFind(v.homeAddress, (homeLat, homeLng) => set({ homeLat, homeLng }));
  return (
    <Shell title={value.name ? `${value.name}さん` : '職員を追加'} busy={busy} onClose={onClose} onSave={() => onSave(v)}>
      <div className="grid2">
        <label className="f">お名前<input type="text" required value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="名字と名前の間に空白" /></label>
        <label className="f">表に出す名前<input type="text" value={v.short} onChange={(e) => set({ short: e.target.value })} placeholder="空なら名字" /></label>
        <label className="f">資格<select value={v.license} onChange={(e) => set({ license: e.target.value as Staff['license'] })}><option value="Ns">看護師</option><option value="OT">作業療法士</option></select></label>
        <label className="f">働き方<input type="text" value={v.employment} onChange={(e) => set({ employment: e.target.value })} list="emp" /><datalist id="emp"><option value="常勤" /><option value="非常勤" /></datalist></label>
        <label className="f">勤務の始まり<input type="time" value={v.workFrom.padStart(5, '0')} onChange={(e) => set({ workFrom: e.target.value })} /></label>
        <label className="f">勤務の終わり<input type="time" value={v.workTo.padStart(5, '0')} onChange={(e) => set({ workTo: e.target.value })} /></label>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="mut">勤務の曜日</legend><div className="row">{WD.map((w, i) => <label key={w} className="check"><input type="checkbox" checked={v.workdays.includes(i)} onChange={(e) => set({ workdays: (e.target.checked ? [...v.workdays, i] : v.workdays.filter((x) => x !== i)).sort() })} />{w}</label>)}</div></fieldset>
      <div className="grid2">
        <label className="f">移動手段<input type="text" value={v.transport} onChange={(e) => set({ transport: e.target.value })} placeholder="自由に書けます" /></label>
        <label className="f">おもに使う社有車<select value={v.vehicleId} onChange={(e) => set({ vehicleId: e.target.value })}><option value="">なし</option>{vehicles.map((x) => <option key={x.id} value={x.id}>{x.number} {x.plate}</option>)}</select></label>
        <label className="f">地図の色<input type="color" value={v.color} onChange={(e) => set({ color: e.target.value })} /></label>
        <label className="f">行程表の並び順<input type="number" value={v.sort} onChange={(e) => set({ sort: Number(e.target.value) })} /></label>
        <label className="f">勤務表の並び順（0なら行程表と同じ）<input type="number" min={0} value={v.rosterSort ?? 0} onChange={(e) => set({ rosterSort: Number(e.target.value) })} /></label>
      </div>
      <label className="f">自宅の住所（管理者の地図だけに出ます）<span className="row" style={{ flexWrap: 'nowrap' }}><input type="text" value={v.homeAddress} onChange={(e) => set({ homeAddress: e.target.value, homeLat: null, homeLng: null })} />{search}</span></label>
      <Terms v={v} set={set} words={['入職した日', '退職する日']} />
      <Aliases v={v.aliases} set={(aliases) => set({ aliases })} />
      <label className="check"><input type="checkbox" checked={v.inRoster !== false} onChange={(e) => set({ inRoster: e.target.checked })} />勤務表に出す</label>
      <label className="check"><input type="checkbox" checked={v.tint} onChange={(e) => set({ tint: e.target.checked })} />行程表の空き時間を薄い緑にする</label>
      <label className="f">メモ（管理者だけ）<textarea value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="自由に書けます" /></label>
    </Shell>
  );
}

function ClientForm({ value, busy, onSave, onClose }: { value: Client; busy: boolean; onSave: (v: Client) => void; onClose: () => void }) {
  const [v, set] = useForm(value);
  const search = useFind(v.address, (lat, lng) => set({ lat, lng }));
  const rule = (i: number, p: Partial<VisitRule>) => set({ rules: v.rules.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  return (
    <Shell title={value.name ? `${value.name}様` : '利用者様を追加'} busy={busy} onClose={onClose} onSave={() => onSave(v)}>
      <div className="grid2">
        <label className="f">お名前（表に出る名前）<input type="text" required value={v.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="f">郵便番号<input type="text" inputMode="numeric" value={v.postal} onChange={(e) => set({ postal: e.target.value })} /></label>
      </div>
      <label className="f">住所<span className="row" style={{ flexWrap: 'nowrap' }}><input type="text" value={v.address} onChange={(e) => set({ address: e.target.value, lat: null, lng: null })} />{search}</span></label>
      <div className="col tight"><strong className="small">訪問の条件</strong>
        {v.rules.map((r, i) => (
          <div key={i} className="card" style={{ padding: 12, boxShadow: 'none' }}><div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(118px,1fr))' }}>
            <label className="f">曜日<select value={r.weekday} onChange={(e) => rule(i, { weekday: Number(e.target.value) })}>{WD.map((w, k) => <option key={w} value={k}>{w}</option>)}</select></label>
            <label className="f">始まり<input type="time" value={r.start.padStart(5, '0')} onChange={(e) => rule(i, { start: e.target.value })} /></label>
            <label className="f">時間<span className="unit"><input type="number" min={5} step={5} value={r.minutes} onChange={(e) => rule(i, { minutes: Number(e.target.value) })} /><span>分</span></span></label>
            <label className="f">資格<select value={r.license} onChange={(e) => rule(i, { license: e.target.value as VisitRule['license'] })}>{Object.entries(LIC).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label className="f">回数<select value={r.frequency} onChange={(e) => rule(i, { frequency: e.target.value as VisitRule['frequency'] })}>{Object.entries(FREQ).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label className="f">人数<span className="unit"><input type="number" min={1} max={4} value={r.people} onChange={(e) => rule(i, { people: Number(e.target.value) })} /><span>名</span></span></label>
          </div><div className="row" style={{ marginTop: 8, flexWrap: 'nowrap' }}><input type="text" aria-label="条件のメモ" placeholder="メモ（自由に書けます）" value={r.note} onChange={(e) => rule(i, { note: e.target.value })} /><button type="button" className="btn icon" aria-label="この条件を消す" onClick={() => set({ rules: v.rules.filter((_, k) => k !== i) })}><Icon n="x" size={18} /></button></div></div>
        ))}
        <button type="button" className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => set({ rules: [...v.rules, { weekday: 1, start: '9:00', minutes: 60, license: 'Ns', frequency: 'weekly', people: 1, note: '' }] })}><Icon n="plus" size={18} />条件を足す</button></div>
      <Terms v={v} set={set} words={['利用を始める日', '利用が終わる日']} />
      <Aliases v={v.aliases} set={(aliases) => set({ aliases })} />
      <div className="row"><label className="check"><input type="checkbox" checked={!!v.color} onChange={(e) => set({ color: e.target.checked ? '#ffff00' : '' })} />行程表で色を付ける</label>{v.color && <input type="color" aria-label="行程表の色" value={v.color.toLowerCase()} onChange={(e) => set({ color: e.target.value })} />}</div>
      <label className="f">メモ（管理者だけ）<textarea value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="自由に書けます" /></label>
    </Shell>
  );
}

function CarForm({ value, busy, onSave, onClose }: { value: Vehicle; busy: boolean; onSave: (v: Vehicle) => void; onClose: () => void }) {
  const { staff } = useStore();
  const [v, set] = useForm(value);
  const oil = Array.from({ length: 4 }, (_, i) => v.oil[i] ?? { km: '', date: '' });
  return (
    <Shell title={value.plate ? `社有車 ${value.number}` : '車を追加'} busy={busy} onClose={onClose} onSave={() => onSave({ ...v, oil: oil.filter((o) => o.km || o.date) })}>
      <div className="grid2">
        <label className="f">番号（①など）<input type="text" value={v.number} onChange={(e) => set({ number: e.target.value })} /></label>
        <label className="f">車両No.<input type="text" required value={v.plate} onChange={(e) => set({ plate: e.target.value })} /></label>
        <label className="f">おもに使う人<select value={v.staffId} onChange={(e) => set({ staffId: e.target.value })}><option value="">決めない</option>{staff.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</select></label>
      </div>
      <strong className="small">オイル交換（使用届の下の欄に出ます）</strong>
      {oil.map((o, i) => <div key={i} className="row"><label className="f grow">距離<span className="unit"><input type="text" inputMode="numeric" value={o.km} onChange={(e) => set({ oil: oil.map((x, k) => (k === i ? { ...x, km: e.target.value } : x)) })} /><span>km</span></span></label><label className="f grow">交換した日<input type="date" value={o.date} onChange={(e) => set({ oil: oil.map((x, k) => (k === i ? { ...x, date: e.target.value } : x)) })} /></label></div>)}
      <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => set({ active: e.target.checked })} />今も使っている</label>
      <label className="f">メモ<textarea value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="自由に書けます" /></label>
    </Shell>
  );
}

const Shell = ({ title, busy, onSave, onClose, children }: { title: string; busy: boolean; onSave: () => void; onClose: () => void; children: ReactNode }) => (
  <Modal title={title} onClose={onClose}>
    <form className="col" onSubmit={(e) => { e.preventDefault(); onSave(); }}>{children}<button className="btn big" disabled={busy}>{busy ? '保存しています…' : '保存する'}</button></form>
  </Modal>
);
