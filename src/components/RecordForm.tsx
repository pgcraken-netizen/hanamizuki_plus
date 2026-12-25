'use client';
import { useState, type ReactNode } from 'react';
import { emptyRecord } from '@/lib/defaults';
import { kmOf } from '@/lib/trips';
import type { Vehicle, VisitRecord } from '@/lib/types';
import { Icon } from './ui';

const CARS: [VisitRecord['car'], string][] = [['company', '社有車'], ['private', '個人車'], ['none', '使っていない'], ['other', 'その他']];

/** 予実記録。訪問の結果と、車の移動を残す。従業員の画面と、管理者が直す画面で同じものを使う */
export function RecordForm({ initial, route, lastMeter, vehicles, defaultVehicle, busy, map, onSave }: { /** 車の欄の上に出す、その日の地図 */ map?: ReactNode; initial: VisitRecord | null; route?: string; lastMeter?: string; vehicles: Pick<Vehicle, 'id' | 'number' | 'plate' | 'staffId'>[]; defaultVehicle: string; busy: boolean; onSave: (r: VisitRecord) => void }) {
  const [r, setR] = useState<VisitRecord>(() => initial ?? { ...emptyRecord(), route: route ?? '', vehicleId: defaultVehicle, meterStart: lastMeter ?? '', car: 'company' });
  const [direct, setDirect] = useState(!!initial?.km && !initial.meterEnd);
  const set = (p: Partial<VisitRecord>) => setR((o) => ({ ...o, ...p }));
  const km = kmOf(r);
  const back = r.meterStart && r.meterEnd && Number(r.meterEnd) < Number(r.meterStart);
  const drives = r.car === 'company' || r.car === 'private';
  const meter = (k: 'meterStart' | 'meterEnd') => (e: { target: { value: string } }) => set({ [k]: e.target.value.normalize('NFKC').replace(/[^\d.]/g, '') });
  return (
    <form className="col" onSubmit={(e) => { e.preventDefault(); onSave(drives ? (direct ? { ...r, meterStart: '', meterEnd: '' } : { ...r, km: '' }) : { ...r, meterStart: '', meterEnd: '', km: '', rideStart: '', rideEnd: '', toll: '', route: r.route }); }}>
      <section className="card col"><h2>結果</h2>
      <div className="col tight"><h3>予定とくらべて</h3><div className="choice" role="group" aria-label="予定とくらべて">{([['same', '予定どおり'], ['changed', '変更あり']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={r.diff === k} onClick={() => set({ diff: k })}>{r.diff === k && <Icon n="check" size={18} w={2.4} />}{t}</button>)}</div></div>
      <label className="f">変わったこと・メモ<textarea maxLength={400} rows={2} value={r.diffNote} onChange={(e) => set({ diffNote: e.target.value })} placeholder="例：〇時に変更、訪問が中止になった　など" /></label>
      </section>
      <section className="card col"><h2>車の移動</h2>
      {map}
      <div className="col tight"><h3>使った車</h3><div className="choice" role="group" aria-label="使った車">{CARS.map(([k, t]) => <button key={k} type="button" aria-pressed={r.car === k} onClick={() => set({ car: k })}>{r.car === k && <Icon n="check" size={18} w={2.4} />}{t}</button>)}</div></div>
      {r.car === 'other' && <label className="f">車について<input type="text" maxLength={100} value={r.carNote} onChange={(e) => set({ carNote: e.target.value })} placeholder="自由に書けます" /></label>}
      {r.car === 'company' && vehicles.length > 0 && <label className="f">どの社有車<select value={r.vehicleId} onChange={(e) => set({ vehicleId: e.target.value })}><option value="">選んでください</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.number} {v.plate}</option>)}</select></label>}
      {drives && <>
        {!direct ? <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="f"><h3>朝のメーター</h3><span className="unit"><input type="text" inputMode="decimal" value={r.meterStart} onChange={meter('meterStart')} /><span>km</span></span></label>
          <label className="f"><h3>夜のメーター</h3><span className="unit"><input type="text" inputMode="decimal" value={r.meterEnd} onChange={meter('meterEnd')} /><span>km</span></span></label>
        </div> : <label className="f"><h3>今日の距離</h3><span className="unit"><input type="text" inputMode="decimal" value={r.km} onChange={(e) => set({ km: e.target.value.normalize('NFKC').replace(/[^\d.]/g, '') })} /><span>km</span></span></label>}
        {!direct && <div className="row" style={{ background: 'var(--soft)', borderRadius: 14, padding: '10px 16px' }}><span className="grow">今日の距離</span><strong className="num" style={{ fontSize: 20, color: 'var(--main)' }}>{km ?? '―'} km</strong></div>}
        {back && <p className="err" role="alert">夜のメーターが朝より小さいようです。数字を見直してください</p>}
        {!direct && r.meterStart && !r.meterEnd && <p className="mut">夜のメーターがまだのようです。あとから足すこともできます。</p>}
        <button type="button" className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setDirect(!direct)}>{direct ? 'メーターで書く' : 'メーターを見忘れたとき：距離だけ書く'}</button>
        <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="f"><h3>乗った時刻</h3><input type="time" value={r.rideStart} onChange={(e) => set({ rideStart: e.target.value })} /></label>
          <label className="f"><h3>降りた時刻</h3><input type="time" value={r.rideEnd} onChange={(e) => set({ rideEnd: e.target.value })} /></label>
        </div>
        <label className="f"><h3>まわった順</h3><textarea maxLength={400} rows={2} value={r.route} onChange={(e) => set({ route: e.target.value })} placeholder="例：自→〇〇様→プ→自" /></label>
        <label className="f"><h3>有料道路代</h3><span className="unit"><input type="text" inputMode="numeric" value={r.toll} onChange={(e) => set({ toll: e.target.value.normalize('NFKC').replace(/\D/g, '') })} placeholder="なければ空のままで" /><span>円</span></span></label>
      </>}
      </section>
      <button className="btn big" disabled={busy || !!back}>{busy ? '記録しています…' : initial ? '書き直す' : '記録する'}</button>
    </form>
  );
}
