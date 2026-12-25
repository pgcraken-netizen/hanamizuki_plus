'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '@/components/admin/store';
import { RecordForm } from '@/components/RecordForm';
import { Icon, Loading, Modal, call, useBusy } from '@/components/ui';
import { addMonths, daysIn, jpDate, jpMonth, mdw, monthOf, stampJst, weekday } from '@/lib/time';
import { draftRoute, formDays, kmOf, sumKm, sumToll, yenFor } from '@/lib/trips';
import type { RecordRow, VisitRecord } from '@/lib/types';

const CAR: Record<VisitRecord['car'], string> = { company: '社有車', private: '個人車', none: 'なし', other: 'その他' };

export default function Page() {
  const s = useStore();
  const [busy, run] = useBusy();
  const [month, setMonth] = useState(monthOf(s.today));
  const [records, setRecords] = useState<RecordRow[] | null>(null);
  const [staffId, setStaff] = useState(s.staff.find((x) => !x.endDate || x.endDate >= s.today)?.id ?? '');
  const [date, setDate] = useState<string | null>(null);
  const [hist, setHist] = useState<RecordRow[]>([]);
  const load = useCallback(() => run(async () => setRecords((await call<{ records: RecordRow[] }>(`/api/admin/records?month=${month}`)).records)), [month, run]);
  useEffect(() => { setRecords(null); void load(); if (s.month !== month) s.setMonth(month); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const staff = s.staff.find((x) => x.id === staffId);
  const doc = s.ctx.docs[month];
  const mine = useMemo(() => new Map((records ?? []).filter((r) => r.staffId === staffId).map((r) => [r.date, r])), [records, staffId]);
  const forms = useMemo(() => (staff ? { kojin: formDays('private', month, staff, doc, records ?? []), shayou: formDays('company', month, staff, doc, records ?? []) } : null), [staff, month, doc, records]);
  const visits = (d: string) => doc?.visits.filter((v) => v.date === d && v.staffId === staffId) ?? [];
  const days = daysIn(month).filter((d) => mine.has(d) || visits(d).length || (weekday(d) !== 0 && doc?.roster[staffId]?.[d]?.plan === '○'));
  const edit = (d: string) => { setDate(d); setHist([]); void call<{ history: RecordRow[] }>(`/api/admin/records?staff=${staffId}&date=${d}`).then((r) => setHist(r.history), () => {}); };
  const get = (type: string) => (location.href = `/api/admin/export?type=${type}&month=${month}&staff=${encodeURIComponent(staffId)}`);
  const rec = date ? mine.get(date) : undefined;

  return (
    <>
      <div className="row">
        <button type="button" className="btn icon" aria-label="前の月" onClick={() => setMonth(addMonths(month, -1))}><Icon n="left" /></button><h1>{jpMonth(month)}の使用届</h1><button type="button" className="btn icon" aria-label="次の月" onClick={() => setMonth(addMonths(month, 1))}><Icon n="right" /></button>
        <div className="grow" /><label className="f" style={{ width: 200 }}>職員<select value={staffId} onChange={(e) => setStaff(e.target.value)}>{s.staff.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</select></label>
      </div>
      {!records || !forms || !staff ? <Loading /> : <>
        <div className="grid2">
          <section className="card col tight"><h2>社有車貸与使用届</h2><p>距離の合計　<strong className="num">{sumKm(forms.shayou)} km</strong>　有料道路代　<strong className="num">{sumToll(forms.shayou).toLocaleString()}円</strong></p><div><button type="button" className="btn" onClick={() => get('shayou')}><Icon n="out" />Excelで出す</button></div></section>
          <section className="card col tight"><h2>個人所有車両使用届</h2><p>距離の合計　<strong className="num">{sumKm(forms.kojin)} km</strong>　金額　<strong className="num">{(yenFor(sumKm(forms.kojin), s.settings.yenPerKm) + sumToll(forms.kojin)).toLocaleString()}円</strong></p><div><button type="button" className="btn" onClick={() => get('kojin')}><Icon n="out" />Excelで出す</button></div></section>
        </div>
        <section className="card"><h2>{staff.short}さんの予実記録</h2>
          <div style={{ overflowX: 'auto' }}><table className="table" style={{ marginTop: 8 }}><thead><tr><th>日付</th><th>車</th><th>メーター</th><th>距離</th><th>まわった順</th><th>予定との違い</th><th /></tr></thead><tbody>
            {days.map((d) => {
              const r = mine.get(d)?.data;
              const km = r ? kmOf(r) : null;
              return <tr key={d} className="click" onClick={() => edit(d)}><td style={{ whiteSpace: 'nowrap' }}>{mdw(d)}</td>{r ? <><td>{CAR[r.car]}{r.carNote && `（${r.carNote}）`}</td><td className="num small">{r.meterStart && `${r.meterStart}→${r.meterEnd || '？'}`}</td><td className="num">{km !== null ? `${km} km` : r.car === 'company' || r.car === 'private' ? <span className="pill warn">まだ</span> : ''}</td><td className="small">{r.route}</td><td className="small">{r.diff === 'changed' ? '変更あり' : '予定どおり'} {r.diffNote}</td></> : <td colSpan={5} className="mut">{d <= s.today ? '記録がまだのようです' : ''}</td>}<td><button type="button" className="btn quiet" aria-label={`${mdw(d)}を直す`}><Icon n="pen" size={18} /></button></td></tr>;
            })}
          </tbody></table></div>
          {!days.length && <p style={{ marginTop: 10 }}>この月の予定と記録はありません。</p>}
          <div style={{ marginTop: 12 }}><label className="f" style={{ width: 220 }}>ほかの日を記録する<input type="date" min={`${month}-01`} max={daysIn(month).pop()} value="" onChange={(e) => monthOf(e.target.value) === month && edit(e.target.value)} /></label></div>
        </section>
      </>}
      {date && staff && <Modal title={`${staff.short}さん　${jpDate(date)}`} onClose={() => setDate(null)}>
        <RecordForm key={date} initial={rec?.data ?? null} route={draftRoute(visits(date), s.names.clients)} vehicles={s.vehicles.filter((v) => v.active)} defaultVehicle={staff.vehicleId || s.vehicles.find((v) => v.staffId === staff.id)?.id || ''} busy={busy}
          onSave={(data) => void run(async () => { await call('/api/admin/records', { staffId, date, data }); await load(); setDate(null); }, '記録しました')} />
        {hist.length > 0 && <details><summary style={{ cursor: 'pointer', fontWeight: 700 }}>書き換えの記録</summary>{hist.map((h, i) => <p key={i} className="small">{stampJst(h.updatedAt)}　{h.updatedBy}　{CAR[h.data.car]} {kmOf(h.data) ?? '―'} km {h.data.route}</p>)}</details>}
      </Modal>}
    </>
  );
}
