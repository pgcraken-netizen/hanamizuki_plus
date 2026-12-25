'use client';
import { useMemo, useState } from 'react';
import { Icon, Seg } from '@/components/ui';
import { STATE_WORD, addPlans, aheadText, editPlanned, followers, type Edit, type Patch, type Planned } from '@/lib/ahead';
import { KIND_LABEL } from '@/lib/defaults';
import { WD, hm, jpDate, mdw, monthOf, parseHm, weekday } from '@/lib/time';
import type { Ahead, AheadSpot, AheadState, VisitKind } from '@/lib/types';
import type { Slot } from './Koutei';
import { useStore } from './store';

const STATES: [AheadState, string][] = [['unchecked', STATE_WORD.unchecked], ['tentative', STATE_WORD.tentative], ['fixed', STATE_WORD.fixed]];

export function StateSeg({ value, onChange, label = '予定の確かさ' }: { value: AheadState; onChange: (v: AheadState) => void; label?: string }) {
  return <div className="stseg" role="group" aria-label={label}>{STATES.map(([k, t]) => <button key={k} type="button" className={k} aria-pressed={value === k} onClick={() => onChange(k)}><i />{t}</button>)}</div>;
}
StateSeg.Tag = function Tag({ p }: { p: Planned }) {
  return <em className={`sttag ${p.state}`}>{STATE_WORD[p.state]}</em>;
};

const HoursField = ({ start, setStart, len, setLen }: { start: string; setStart: (s: string) => void; len: string; setLen: (s: string) => void }) => (
  <div className="row" style={{ flexWrap: 'nowrap' }}>
    <label className="f grow">始まり<input type="time" step={300} value={start.padStart(5, '0')} onChange={(e) => setStart(e.target.value)} /></label>
    <label className="f grow">長さ<span className="unit"><input type="number" min={5} step={5} value={len} onChange={(e) => setLen(e.target.value)} /><span>分</span></span></label>
  </div>
);
const badTime = (s: number | null, n: number) => (s === null ? '始まりの時刻を確かめてください' : !(n >= 5 && s + n <= 1440) ? '長さを確かめてください' : '');

function StaffSelect({ value, onChange, date }: { value: string; onChange: (v: string) => void; date: string }) {
  const { staff } = useStore();
  return <label className="f">担当<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">まだ決めない</option>{staff.filter((x) => !x.endDate || x.endDate >= date || x.id === value).map((x) => <option key={x.id} value={x.id}>{x.short}さん</option>)}</select></label>;
}

/** 選んだ予定を変える。この日だけか、これからの同じ予定も全部かを選べる */
export function PlanPanel({ p, all, label, busy, built, last, onEdit, onClose }: { p: Planned; all: Planned[]; label: string; busy: boolean; built: (m: string) => boolean; last: string; onEdit: (e: Edit, ok: string) => void; onClose: () => void }) {
  const { names } = useStore();
  const { v } = p;
  const [date, setDate] = useState(v.date);
  const [start, setStart] = useState(hm(v.start));
  const [len, setLen] = useState(String(v.end - v.start));
  const [staff, setStaff] = useState(v.staffId ?? '');
  const [note, setNote] = useState(v.note ?? '');
  const [state, setState] = useState<AheadState>(p.state);
  const [memo, setMemo] = useState(p.item?.memo ?? '');
  const [range, setRange] = useState<'one' | 'until' | 'all'>('one');
  const [until, setUntil] = useState('');
  const list = useMemo(() => (range === 'one' ? [p] : followers(all, p, range === 'until' ? until || v.date : undefined)), [range, until, all, p, v.date]);
  const s = parseHm(start);
  const n = Number(len);
  const days = date ? Math.round((Date.parse(date) - Date.parse(v.date)) / 86400000) : 0;
  const bad = badTime(s, n) || (!date ? '日付を入れてください' : date > last ? `${jpDate(last)}まで入れられます` : days && built(monthOf(date)) ? 'その月はもうシフトを作ってあります' : '');
  const once = range !== 'all';
  const many = list.length > 1 ? `${list.length}件を` : '';
  const text = aheadText(p, names);
  const was = p.item?.was;
  const moved = days !== 0 || s !== v.start || n !== v.end - v.start || staff !== (v.staffId ?? '') || note !== (v.note ?? '');
  // 中身を変えたのに「未確認」のままなら、仮予定にする
  const patch = (): Patch => ({ memo, state: moved && !p.gone && state === 'unchecked' ? 'tentative' : state, ...(p.gone ? {} : { ...(days ? { days } : {}), ...(s !== v.start ? { start: s! } : {}), ...(n !== v.end - v.start ? { length: n } : {}), ...(staff !== (v.staffId ?? '') || note !== (v.note ?? '') ? { to: { ...(staff !== (v.staffId ?? '') ? { staffId: staff || null } : {}), ...(note !== (v.note ?? '') ? { note } : {}) } } : {}) }) });
  return (
    <section className="card col">
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <div className="grow"><h2>{p.gone ? '取りやめの予定' : '予定を変える'}</h2><p style={{ marginTop: 4 }}><strong>{jpDate(v.date)} {hm(v.start)}　{label}</strong>{text && !p.gone && <><br /><span className="small">{text}</span></>}</p></div>
        <button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}><Icon n="x" /></button>
      </div>
      {v.check && <p className="small" style={{ background: 'var(--infobg)', borderRadius: 12, padding: '6px 12px' }}>{v.check}</p>}
      {p.lost && <p className="small err">もとの予定（{was && `${mdw(was.date)} ${hm(was.start)}`}）が見つからなくなりました。このまま要るか確かめてください。</p>}
      <div className="col tight"><strong className="small">予定の確かさ</strong><StateSeg value={state} onChange={setState} /></div>
      {!p.gone && <>
        <label className="f">日付<input type="date" value={date} max={last} onChange={(e) => setDate(e.target.value)} /></label>
        <HoursField {...{ start, setStart, len, setLen }} />
        <StaffSelect value={staff} onChange={setStaff} date={v.date} />
        <label className="f">メモ（従業員にも見えます）<input type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="自由に書けます" /></label>
      </>}
      <label className="f">理由や確かめること（管理者だけ）<input type="text" maxLength={200} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="例：ご家族の返事待ち" /></label>
      <fieldset className="ranges"><legend>どこまで変えるか</legend>
        <label className="check"><input type="radio" name="range" checked={range === 'one'} onChange={() => setRange('one')} />この日だけ</label>
        <label className="check"><input type="radio" name="range" checked={range === 'until'} onChange={() => setRange('until')} />日にちを決めて、毎週</label>
        {range === 'until' && <input type="date" aria-label="いつまで" min={v.date} max={last} value={until} onChange={(e) => setUntil(e.target.value)} />}
        <label className="check"><input type="radio" name="range" checked={range === 'all'} onChange={() => setRange('all')} />これからの{WD[weekday(v.date)]}曜の同じ予定を全部</label>
      </fieldset>
      {bad && <p className="err small">{bad}</p>}
      <button type="button" className="btn" disabled={busy || !!bad || (range === 'until' && !until)} onClick={() => onEdit(editPlanned(list, patch(), once), `${many}保存しました`)}>{many}{moved && !p.gone ? '変える' : '保存する'}</button>
      <div className="row">
        {p.gone ? <button type="button" className="btn sub grow" disabled={busy} onClick={() => onEdit(editPlanned(list, { cancel: false, state: 'unchecked', memo: '' }, once), '取りやめをやめました')}>取りやめをやめる</button>
          : <button type="button" className="btn danger grow" disabled={busy} onClick={() => onEdit(editPlanned(list, { cancel: true, memo, state: state === 'unchecked' ? 'tentative' : state }, once), `${many}取りやめにしました`)}>{many}取りやめる</button>}
        {p.item?.was && !p.gone && <button type="button" className="btn quiet" disabled={busy} onClick={() => onEdit({ put: [], del: list.flatMap((q) => (q.item?.was ? [q.item.id] : [])) }, 'いつもの予定に戻しました')}>いつもの予定に戻す</button>}
      </div>
    </section>
  );
}

/** 新しい予定を足す */
export function AddPlan({ slot, clientId, busy, built, last, onAdd, onClose }: { slot: Slot; clientId: string; busy: boolean; built: (m: string) => boolean; last: string; onAdd: (items: Ahead[]) => void; onClose: () => void }) {
  const { clients } = useStore();
  const [kind, setKind] = useState<VisitKind>('visit');
  const [client, setClient] = useState(clientId);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(slot.date);
  const [start, setStart] = useState(hm(slot.start));
  const [len, setLen] = useState('60');
  const [staff, setStaff] = useState(slot.staffId ?? '');
  const [state, setState] = useState<AheadState>('tentative');
  const [memo, setMemo] = useState('');
  const [every, setEvery] = useState<'0' | '1' | '2'>('0');
  const [until, setUntil] = useState('');
  const s = parseHm(start);
  const n = Number(len);
  const bad = badTime(s, n) || (kind === 'visit' && !client ? '利用者様を選んでください' : !date ? '日付を入れてください' : date > last ? `${jpDate(last)}まで入れられます` : built(monthOf(date)) ? 'その月はもうシフトを作ってあります' : '');
  const pick = (id: string) => {
    setClient(id);
    const c = clients.find((x) => x.id === id);
    const r = c?.rules.find((x) => x.weekday === weekday(date)) ?? c?.rules[0];
    if (r?.minutes) setLen(String(r.minutes));
  };
  const make = () => {
    const spot: AheadSpot = { date, start: s!, end: s! + n, kind, staffId: staff || null, clientId: kind === 'visit' ? client : null, ...(title && kind !== 'visit' ? { title } : {}) };
    onAdd(addPlans(spot, Number(every) as 0 | 1 | 2, until, last, state, memo, built));
  };
  return (
    <section className="card col">
      <div className="row" style={{ flexWrap: 'nowrap' }}><h2 className="grow">予定を足す</h2><button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}><Icon n="x" /></button></div>
      <div className="col tight"><strong className="small">予定の確かさ</strong><StateSeg value={state} onChange={setState} /></div>
      <label className="f">内容<select value={kind} onChange={(e) => setKind(e.target.value as VisitKind)}>{Object.entries(KIND_LABEL).filter(([k]) => k !== 'free').map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      {kind === 'visit' ? <label className="f">利用者様<select value={client} onChange={(e) => pick(e.target.value)}><option value="">選んでください</option>{clients.filter((c) => !c.endDate || c.endDate >= date).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        : <label className="f">表に出す言葉<input type="text" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="自由に書けます" /></label>}
      <label className="f">日付<input type="date" value={date} max={last} onChange={(e) => setDate(e.target.value)} /></label>
      <HoursField {...{ start, setStart, len, setLen }} />
      <StaffSelect value={staff} onChange={setStaff} date={date} />
      <div className="col tight"><strong className="small">くり返し</strong><Seg label="くり返し" value={every} onChange={setEvery} options={[['0', '1回だけ'], ['1', '毎週'], ['2', '隔週']]} />
        {every !== '0' && <label className="f">いつまで（空なら、これからずっと）<input type="date" min={date} max={last} value={until} onChange={(e) => setUntil(e.target.value)} /></label>}</div>
      <label className="f">理由や確かめること（管理者だけ）<input type="text" maxLength={200} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="自由に書けます" /></label>
      {bad && <p className="err small">{bad}</p>}
      <button type="button" className="btn" disabled={busy || !!bad} onClick={make}>予定を足す</button>
    </section>
  );
}

type Act = 'state' | 'shift' | 'staff' | 'cancel' | 'reset';

/** 見えている予定を、まとめて変える */
export function BulkPlan({ list, period, busy, onEdit }: { list: Planned[]; period: string; busy: boolean; onEdit: (e: Edit, ok: string) => void }) {
  const [act, setAct] = useState<Act>('state');
  const [state, setState] = useState<AheadState>('fixed');
  const [after, setAfter] = useState<AheadState>('tentative');
  const [shift, setShift] = useState(30);
  const [staff, setStaff] = useState('');
  const [wd, setWd] = useState<number[]>([]);
  const days = [...new Set(list.map((p) => weekday(p.v.date)))].sort();
  const live = list.filter((p) => !wd.length || wd.includes(weekday(p.v.date))).filter((p) => (act === 'reset' ? !!p.item?.was : act === 'state' ? p.state !== state : !p.gone));
  const out = act === 'shift' && live.some((p) => p.v.start + shift < 0 || p.v.end + shift > 1440);
  const go = () => {
    const n = `${live.length}件を`;
    if (act === 'reset') return onEdit({ put: [], del: live.map((p) => p.item!.id) }, `${n}いつもの予定に戻しました`);
    const patch: Patch = act === 'state' ? { state } : act === 'shift' ? { shift, state: after } : act === 'staff' ? { to: { staffId: staff || null }, state: after } : { cancel: true, state: after };
    onEdit(editPlanned(live, patch, true), act === 'state' ? `${n}「${STATE_WORD[state]}」にしました` : act === 'cancel' ? `${n}取りやめにしました` : `${n}変えました`);
  };
  return (
    <section className="card col">
      <div><h2 style={{ fontSize: 18 }}>まとめて変える</h2><p className="mut">今見えている{period}の予定が対象です。上の利用者様や職員でしぼると、その方だけになります。1件だけなら、予定を押してください。</p></div>
      <label className="f">すること<select value={act} onChange={(e) => setAct(e.target.value as Act)}><option value="state">確かさを変える</option><option value="shift">時間をずらす</option><option value="staff">担当を替える</option><option value="cancel">取りやめる</option><option value="reset">いつもの予定に戻す</option></select></label>
      {act === 'state' && <StateSeg value={state} onChange={setState} />}
      {act === 'shift' && <div className="col tight"><div className="row" style={{ justifyContent: 'center' }}><button type="button" className="btn sub slim" onClick={() => setShift(shift - 10)}>10分早く</button><strong className="num">{shift === 0 ? '0分' : `${Math.abs(shift)}分${shift < 0 ? '早く' : '遅く'}`}</strong><button type="button" className="btn sub slim" onClick={() => setShift(shift + 10)}>10分遅く</button></div>{out && <p className="err small">日付をまたぐ予定があります</p>}</div>}
      {act === 'staff' && <StaffSelect value={staff} onChange={setStaff} date="" />}
      {days.length > 1 && <div className="row" style={{ gap: 6 }} role="group" aria-label="曜日でしぼる">{days.map((d) => <button key={d} type="button" className="wd" aria-pressed={wd.includes(d)} onClick={() => setWd(wd.includes(d) ? wd.filter((x) => x !== d) : [...wd, d])}>{WD[d]}</button>)}<span className="mut">{wd.length ? '曜だけ' : '全部の曜日'}</span></div>}
      {act !== 'state' && act !== 'reset' && <div className="col tight"><strong className="small">変えたあとの確かさ</strong><StateSeg label="変えたあとの確かさ" value={after} onChange={setAfter} /></div>}
      <button type="button" className={`btn${act === 'cancel' ? ' danger' : ''}`} disabled={busy || !live.length || out || (act === 'shift' && !shift)} onClick={go}>{live.length ? `${live.length}件に反映する` : '対象の予定はありません'}</button>
    </section>
  );
}
