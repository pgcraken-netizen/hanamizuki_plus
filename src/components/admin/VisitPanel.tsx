'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/ui';
import { KIND_LABEL } from '@/lib/defaults';
import { candidates, moveOps, type Candidate } from '@/lib/engine';
import { newId } from '@/lib/names';
import { hm, jpDate, monthOf, parseHm } from '@/lib/time';
import type { Visit, VisitKind } from '@/lib/types';
import type { Slot } from './Koutei';
import { useStore } from './store';

const COMPAT_TEXT: Record<Candidate['compat'], string> = { ok: '相性 ○', ng: '相性 ×', blank: '相性は空欄', unconfirmed: '相性が未確認です' };

export function VisitPanel({ visit, onClose, onDate }: { visit: Visit; onClose: () => void; onDate: (d: string) => void }) {
  const { ctx, names, edit } = useStore();
  const list = useMemo(() => (visit.kind === 'off' ? [] : candidates(ctx, visit)), [ctx, visit]);
  const others = list.filter((c) => c.staff.id !== visit.staffId);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const good = others.filter((c) => c.ok);
  const shown = all ? others : good.slice(0, 3);
  const pick = others.find((c) => c.staff.id === (picked ?? good[0]?.staff.id));
  const who = visit.staffId ? names.staff[visit.staffId]?.short : null;
  const lost = !visit.staffId && visit.fromStaffId ? names.staff[visit.fromStaffId]?.short : null;
  const label = visit.kind === 'visit' ? `${names.clients[visit.clientId ?? '']?.name ?? ''}様` : visit.title || KIND_LABEL[visit.kind];
  const save = (patch: Partial<Visit>) => edit(moveOps(visit, { ...visit, ...patch }));

  return (
    <section className="card col">
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <div className="grow">
          <h2>{who ? '予定を直す' : '代わりの人を選ぶ'}</h2>
          <p style={{ marginTop: 4 }}><strong>{jpDate(visit.date)} {hm(visit.start)}　{label}</strong><br />{who ? `今の担当は${who}さんです。` : lost ? `${lost}さんがお休みの日です。` : '担当がまだ決まっていません。'}</p>
        </div>
        <button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}><Icon n="x" /></button>
      </div>
      {visit.check && <div className="row small" style={{ background: 'var(--infobg)', borderRadius: 14, padding: '8px 12px' }}><span className="grow">{visit.check}。このままでよいか見てください。</span><button type="button" className="btn quiet" onClick={() => save({ check: undefined })}>確かめました</button></div>}
      {visit.kind !== 'off' && (
        <div className="col tight">
          {who && <h3>担当を替える</h3>}
          {shown.map((c) => (
            <label key={c.staff.id} className={`cand${c.ok ? '' : ' ng'}`}>
              <input type="radio" name="cand" checked={pick?.staff.id === c.staff.id} onChange={() => setPicked(c.staff.id)} />
              <span><strong>{c.staff.short}さん</strong><br />この日は{c.count}件{visit.clientId ? `・担当は4週間で${c.recent}回` : ''}{c.reasons.length ? <><br /><span className="err">{c.reasons.join('・')}</span></> : visit.clientId ? <><br />{COMPAT_TEXT[c.compat]}</> : null}</span>
            </label>
          ))}
          {!shown.length && <p className="small">すぐに入れる人が見つかりません。下のボタンから、ほかの人も選べます。</p>}
          <button type="button" className="btn quiet" onClick={() => setAll(!all)}>{all ? '入れる人だけにする' : 'ほかの人も見る'}</button>
          {pick && <button type="button" className="btn" onClick={() => { save({ staffId: pick.staff.id, fromStaffId: null }); setPicked(null); }}>{pick.staff.short}さんにお願いする</button>}
          {who && <button type="button" className="btn quiet" onClick={() => save({ staffId: null, fromStaffId: null })}>担当を「未定」にする</button>}
        </div>
      )}
      <details>
        <summary style={{ minHeight: 44, cursor: 'pointer', fontWeight: 700, color: 'var(--head)', paddingTop: 8 }}>時間や内容を直す</summary>
        <VisitFields key={visit.id + JSON.stringify(visit)} visit={visit} onSave={(v) => { edit(moveOps(visit, v)); onDate(v.date); }} />
      </details>
      <button type="button" className="btn danger" onClick={() => { edit([{ t: 'del', id: visit.id }]); onClose(); }}>この予定をなくす</button>
    </section>
  );
}

export function NewVisit({ slot, onClose, onDone }: { slot: Slot; onClose: () => void; onDone: (v: Visit) => void }) {
  const { edit, names } = useStore();
  const visit: Visit = { id: '', date: slot.date, start: slot.start, end: slot.start + 60, kind: 'visit', staffId: slot.staffId, clientId: null };
  return (
    <section className="card col">
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <h2 className="grow">予定を追加</h2>
        <button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}><Icon n="x" /></button>
      </div>
      <p><strong>{jpDate(slot.date)}　{slot.staffId ? `${names.staff[slot.staffId]?.short}さん` : '担当は未定'}</strong></p>
      <VisitFields key={`${slot.date}${slot.staffId}${slot.start}`} visit={visit} fresh onSave={(v) => { const n = { ...v, id: newId('v') }; edit([{ t: 'put', visit: n }]); onDone(n); }} />
    </section>
  );
}

function VisitFields({ visit, fresh, onSave }: { visit: Visit; fresh?: boolean; onSave: (v: Visit) => void }) {
  const { clients, ctx } = useStore();
  const [v, setV] = useState(visit);
  const [start, setStart] = useState(hm(visit.start));
  const [len, setLen] = useState(String(visit.end - visit.start));
  const set = (p: Partial<Visit>) => setV({ ...v, ...p });
  const s = parseHm(start);
  const n = Number(len);
  const bad = s === null ? '開始の時刻を確かめてください' : !(n >= 5 && s + n <= 1440) ? '長さを確かめてください' : v.kind === 'visit' && !v.clientId ? '利用者様を選んでください' : !ctx.docs[monthOf(v.date)] ? 'その月の表はまだありません' : '';
  const pickClient = (id: string) => {
    const c = clients.find((x) => x.id === id);
    const r = c?.rules.find((x) => x.weekday === new Date(`${v.date}T00:00:00Z`).getUTCDay()) ?? c?.rules[0];
    set({ clientId: id || null });
    if (fresh && r?.minutes) setLen(String(r.minutes));
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <label className="f">内容<select value={v.kind} onChange={(e) => set({ kind: e.target.value as VisitKind, ...(e.target.value === 'visit' ? {} : { clientId: null }) })}>{Object.entries(KIND_LABEL).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      {v.kind === 'visit' ? (
        <label className="f">利用者様<select value={v.clientId ?? ''} onChange={(e) => pickClient(e.target.value)}><option value="">選んでください</option>{clients.filter((c) => !c.endDate || c.endDate >= v.date || c.id === v.clientId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      ) : v.kind !== 'off' && <label className="f">表に出す言葉<input type="text" value={v.title ?? ''} maxLength={40} onChange={(e) => set({ title: e.target.value })} placeholder="自由に書けます" /></label>}
      <label className="f">日付<input type="date" required value={v.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <label className="f grow">始まり<input type="time" step={300} value={start.padStart(5, '0')} onChange={(e) => setStart(e.target.value)} /></label>
        <label className="f grow">長さ<span className="unit"><input type="number" min={5} step={5} value={len} onChange={(e) => setLen(e.target.value)} /><span>分</span></span></label>
      </div>
      {v.kind === 'visit' && <>
        <label className="check"><input type="checkbox" checked={!!v.star} onChange={(e) => set({ star: e.target.checked || undefined })} />★ 2人目として訪問する</label>
        <label className="check"><input type="checkbox" checked={!!v.support} onChange={(e) => set({ support: e.target.checked || undefined })} />引き継ぎの付き添い（水色）</label>
      </>}
      <label className="check"><input type="checkbox" checked={!!v.red} onChange={(e) => set({ red: e.target.checked || undefined })} />赤字にする（変わった所の印）</label>
      <label className="f">メモ（従業員にも見えます）<input type="text" maxLength={200} value={v.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} placeholder="自由に書けます" /></label>
      {bad && <p className="err small">{bad}</p>}
      <button type="button" className="btn" disabled={!!bad} onClick={() => onSave({ ...v, start: s!, end: s! + n })}>{fresh ? '追加する' : 'この内容にする'}</button>
    </div>
  );
}
