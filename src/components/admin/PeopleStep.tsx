'use client';
import { useMemo, useState } from 'react';
import { Icon, Modal } from '@/components/ui';
import { emptyClient, emptyStaff } from '@/lib/defaults';
import { personState, type PersonState } from '@/lib/month';
import { newId } from '@/lib/names';
import { WD, addDays, addMonths, daysIn, stampJst } from '@/lib/time';
import type { Client, Staff } from '@/lib/types';
import { ImportRoster } from './ImportRoster';
import { ClientForm, FREQ, LIC, StaffForm, useSaveEntity } from './PeopleForms';
import { useEditMonth, useStore } from './store';

const PILL: Record<PersonState, [string, string]> = { new: ['done', '新しく加わる'], gone: ['gray', '先月まで'], ends: ['warn', '今月で終わる'], leave: ['info', 'お休みあり'], back: ['done', '戻ってくる'], same: ['', ''] };
type Kind = 'staff' | 'clients';
const WORDS = {
  staff: { who: '職員', suffix: 'さん', unit: '名', end: '退職', add: '職員を追加', lead: '先月と同じ顔ぶれかを確かめます。変わる方だけ「変える」を押してください。' },
  clients: { who: '利用者様', suffix: '様', unit: '名', end: 'ご利用の終了', add: '利用者様を追加', lead: '先月と同じ方々かを確かめます。変わる方だけ「変える」を押してください。' },
};

/** ①職員 ②利用者様。先月とくらべて、変わる人だけを直す */
export function PeopleStep({ kind, month }: { kind: Kind; month: string }) {
  const s = useStore();
  const editMonth = useEditMonth();
  const [busy, save] = useSaveEntity();
  const doc = s.ctx.docs[month];
  const w = WORDS[kind];
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<Staff | Client | null>(null);
  const [form, setForm] = useState<Staff | Client | null>(null);
  const [load, setLoad] = useState(false);
  const last = s.ctx.docs[addMonths(month, -1)];
  const people = useMemo(() => {
    const count = new Map<string, number>();
    for (const v of last?.visits ?? []) {
      const id = kind === 'staff' ? v.staffId : v.clientId;
      if (v.kind === 'visit' && id) count.set(id, (count.get(id) ?? 0) + 1);
    }
    return (kind === 'staff' ? s.staff : s.clients).flatMap((p) => {
      const st = personState(p, month);
      return st ? [{ p, ...st, n: count.get(p.id) ?? 0 }] : [];
    });
  }, [kind, s.staff, s.clients, month, last]);
  if (!doc) return null;
  const hold = doc.hold?.[kind] ?? {};
  const stamp = doc.checked?.[kind];
  const hit = (p: Staff | Client) => !find.trim() || p.name.includes(find.trim());
  const changed = people.filter((x) => (x.state !== 'same' || hold[x.p.id]) && hit(x.p));
  const same = people.filter((x) => x.state === 'same' && !hold[x.p.id] && hit(x.p));
  const nowCount = people.filter((x) => x.state !== 'gone').length;
  const first = `${month}-01`;
  const add = () => {
    const all: { sort: number }[] = kind === 'staff' ? s.staff : s.clients;
    const sort = Math.max(0, ...all.map((x) => x.sort)) + 1;
    setForm({ ...(kind === 'staff' ? emptyStaff(newId('s'), sort) : emptyClient(newId('c'), sort)), startDate: first });
  };
  const holdOp = (id: string, memo: string | null) => editMonth([{ t: 'hold', kind, id, value: memo === null ? null : { memo, at: new Date().toISOString(), by: s.admin.name } }], month);
  const row = ({ p, state, text, n }: (typeof people)[number]) => (
    <li key={p.id}>
      {kind === 'staff' && <span className="dot" style={{ background: (p as Staff).color }} />}
      <span className="grow">
        <strong>{p.name}</strong>{w.suffix}
        {state !== 'same' && <> <span className={`pill ${PILL[state][0]}`}>{PILL[state][1]}</span></>}{hold[p.id] && <> <span className="pill warn">保留</span></>}
        <br /><span className="mut">{text && state !== 'same' ? `${text}　` : ''}{hold[p.id]?.memo ? `${hold[p.id].memo}　` : ''}{about(kind, p)}{n > 0 && <span style={{ whiteSpace: 'nowrap' }}>　先月{n}回</span>}</span>
      </span>
      {hold[p.id] && <button type="button" className="btn quiet" onClick={() => holdOp(p.id, null)}>保留をやめる</button>}
      <button type="button" className="btn sub slim" aria-label={`${p.name}${w.suffix}を変える`} onClick={() => setOpen(p)}>変える</button>
    </li>
  );
  return (
    <div className="col">
      <div className="row">
        <p className="grow">{w.lead}</p>
        <input type="search" aria-label={`${w.who}を探す`} placeholder="お名前で探す" style={{ width: 200 }} value={find} onChange={(e) => setFind(e.target.value)} />
        <button type="button" className="btn sub" onClick={() => setLoad(true)}><Icon n="table" size={18} />Excelの名簿から直す</button>
        <button type="button" className="btn sub" onClick={add}><Icon n="plus" size={18} w={2.4} />{w.add}</button>
      </div>
      <section className="card">
        <h2>先月から変わるところ{changed.length > 0 && `　${changed.length}${w.unit}`}</h2>
        {changed.length ? <ul className="people">{changed.map(row)}</ul> : <p className="mut" style={{ marginTop: 6 }}>今のところ、変わる方はいません。</p>}
      </section>
      <section className="card">
        <h2>先月と同じ　{same.length}{w.unit}</h2>
        <ul className="people two">{same.map(row)}</ul>
        {!people.length && <p>まだ登録がありません。「{w.add}」か「Excelの名簿から直す」から始めてください。</p>}
      </section>
      {stamp ? <p className="pill done" style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}><Icon n="check" size={16} />{stampJst(stamp.at)}に{stamp.by}さんが、この{nowCount}{w.unit}で確認しました</p> : null}
      {load && <ImportRoster start={kind} onClose={() => setLoad(false)} />}
      {open && <Quick kind={kind} p={open} month={month} busy={busy} held={hold[open.id]?.memo} onClose={() => setOpen(null)}
        onHold={(memo) => { holdOp(open.id, memo); setOpen(null); }} onDetail={() => { setForm(open); setOpen(null); }} onSave={(p) => save(kind, p, () => setOpen(null))} />}
      {form && kind === 'staff' && <StaffForm value={form as Staff} busy={busy} onClose={() => setForm(null)} onSave={(v) => save('staff', v, () => setForm(null))} />}
      {form && kind === 'clients' && <ClientForm value={form as Client} busy={busy} onClose={() => setForm(null)} onSave={(v) => save('clients', v, () => setForm(null))} />}
    </div>
  );
}

function about(kind: Kind, p: Staff | Client) {
  if (kind === 'staff') {
    const x = p as Staff;
    return `${LIC[x.license]}・${x.employment}　${x.workdays.map((d) => WD[d]).join('')}`;
  }
  return (p as Client).rules.map((r) => `${WD[r.weekday]}${r.start}${r.frequency === 'weekly' ? '' : `（${FREQ[r.frequency]}）`}`).join('・');
}

/** よくある3つの変更は、名簿の細かい画面を開かずに入れられる */
function Quick({ kind, p, month, busy, held, onClose, onHold, onDetail, onSave }: { kind: Kind; p: Staff | Client; month: string; busy: boolean; held?: string; onClose: () => void; onHold: (memo: string) => void; onDetail: () => void; onSave: (p: Staff | Client) => void }) {
  const w = WORDS[kind];
  const days = daysIn(month);
  const [act, setAct] = useState<'leave' | 'end' | 'hold' | null>(held !== undefined ? 'hold' : null);
  const [from, setFrom] = useState(days[0]);
  const [to, setTo] = useState(days[days.length - 1]);
  const [end, setEnd] = useState(p.endDate || addDays(days[0], -1));
  const [memo, setMemo] = useState(held ?? '');
  const items = [['leave', 'お休みする期間がある'], ['end', `${w.end}になる`], ['hold', 'まだ分からない（保留）']] as const;
  return (
    <Modal title={`${p.name}${w.suffix}`} onClose={onClose}>
      <div className="choice wide">{items.map(([k, t]) => <button key={k} type="button" aria-pressed={act === k} onClick={() => setAct(k)}>{t}</button>)}<button type="button" onClick={onDetail}><Icon n="pen" size={18} />名簿をくわしく直す</button></div>
      {act === 'leave' && <>
        <div className="grid2"><label className="f">お休みの始まり<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="f">お休みの終わり（決まっていなければ空に）<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
        <label className="f">理由<input type="text" value={memo} maxLength={100} placeholder="自由に書けます" onChange={(e) => setMemo(e.target.value)} /></label>
        <button type="button" className="btn big" disabled={busy || !from || (!!to && to < from)} onClick={() => onSave({ ...p, leaves: [...p.leaves, { from, to, note: memo.trim() }] })}>この期間をお休みにする</button>
        {kind === 'staff' && <p className="mut">1日だけのお休みは、④の「お休みの希望」で入れると早いです。</p>}
      </>}
      {act === 'end' && <>
        <label className="f">最後の日<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <button type="button" className="btn big" disabled={busy || !end} onClick={() => onSave({ ...p, endDate: end })}>この日で{w.end}にする</button>
        <p className="mut">次の日からの予定に出なくなります。過去の表と名簿の記録は残ります。</p>
      </>}
      {act === 'hold' && <>
        <label className="f">分からないこと<input type="text" value={memo} maxLength={200} placeholder="例：退院の日がまだ決まっていない" onChange={(e) => setMemo(e.target.value)} /></label>
        <button type="button" className="btn big" onClick={() => onHold(memo.trim())}>保留にして先へ進む</button>
        <p className="mut">先月と同じものとしてシフトに入れておき、⑤の確定の前にもう一度お知らせします。</p>
      </>}
    </Modal>
  );
}

