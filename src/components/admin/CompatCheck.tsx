'use client';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/ui';
import { isActive, lastCompat } from '@/lib/engine';
import { daysIn, jpMonth, stampJst } from '@/lib/time';
import type { Client, Compat } from '@/lib/types';
import { useEditMonth, useStore } from './store';

/** その月に訪問する利用者様ごとの相性の確認。前の月の内容は見せるが、押すまで確定しない */
export function CompatCheck({ month }: { month: string }) {
  const { ctx, admin, names } = useStore();
  const editMonth = useEditMonth();
  const doc = ctx.docs[month];
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<'todo' | 'all'>('todo');
  const [find, setFind] = useState('');
  const staff = useMemo(() => ctx.staff.filter((s) => daysIn(month).some((d) => isActive(s, d))), [ctx.staff, month]);
  const clients = useMemo(() => {
    const ids = new Set(doc?.visits.map((v) => v.clientId));
    return ctx.clients.filter((c) => ids.has(c.id));
  }, [ctx.clients, doc]);
  if (!doc) return null;
  const done = clients.filter((c) => doc.compat[c.id]).length;
  const shown = clients.filter((c) => (filter === 'all' || !doc.compat[c.id] || open === c.id) && (!find || c.name.includes(find.trim())));
  const save = (c: Client, ok: Compat['ok'], memo: string) => {
    editMonth([{ t: 'compat', clientId: c.id, value: { ok, memo, at: new Date().toISOString(), by: admin.name } }], month);
    setOpen(null);
  };
  return (
    <div className="col">
      <div className="row">
        <h2>{Number(month.slice(5))}月の相性チェック</h2>
        <span className={`pill${done === clients.length ? ' done' : ''}`}>確認済み {done} / {clients.length}名</span>
        <div className="grow" />
        <div className="seg" role="group" aria-label="絞り込み">{([['todo', 'まだの方'], ['all', '全員']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{t}</button>)}</div>
        <input type="search" aria-label="利用者様を探す" placeholder="利用者様を探す" style={{ width: 180 }} value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <p className="mut">お一人ずつ見て、「同じでOK」か「変える」を押してください。途中でやめても、続きから始められます。</p>
      {!shown.length && <div className="card row"><img src="/flower.png" alt="" width={48} /><strong>{clients.length ? '確認が終わりました。おつかれさまでした' : 'この月の訪問がまだありません'}</strong></div>}
      {shown.map((c) => {
        const now = doc.compat[c.id];
        const last = lastCompat(ctx.docs, c.id, month);
        const value = now ?? last?.value;
        return (
          <section className="card col tight" key={c.id} style={{ padding: '14px 18px' }}>
            <div className="row">
              <h3>{c.name}様</h3>
              {now ? <span className="pill done"><Icon n="check" size={16} />{stampJst(now.at)} {now.by}さん</span> : <span className="pill gray">まだ</span>}
              <div className="grow" />
              {open !== c.id && !now && last && <button type="button" className="btn" onClick={() => save(c, Object.fromEntries(Object.entries(last.value.ok).filter(([id]) => names.staff[id])), last.value.memo)}>同じでOK</button>}
              {open !== c.id && <button type="button" className="btn sub" onClick={() => setOpen(c.id)}>{now ? '直す' : last ? '変える' : '選ぶ'}</button>}
            </div>
            {open === c.id ? (
              <CompatEdit staff={staff} value={value} onSave={(ok, memo) => save(c, ok, memo)} onCancel={() => setOpen(null)} />
            ) : value ? (
              <p>
                {!now && <span className="mut">{last ? `${jpMonth(last.month)}：` : ''}</span>}
                <strong>○</strong> {staff.filter((s) => value.ok[s.id] === 'ok').map((s) => s.short).join('・') || 'なし'}　<strong>×</strong> {staff.filter((s) => value.ok[s.id] === 'ng').map((s) => s.short).join('・') || 'なし'}
                {staff.some((s) => !value.ok[s.id]) && <span className="mut">　空欄 {staff.filter((s) => !value.ok[s.id]).map((s) => s.short).join('・')}</span>}
                {value.memo && <><br /><span className="mut">メモ：{value.memo}</span></>}
                {!now && last && <><br />先月と同じでいいですか？</>}
                {staff.filter((s) => value.ok[s.id] === 'ok').length === 1 && <><br /><span className="pill warn">交代要員がいません</span></>}
              </p>
            ) : <p className="mut">前の記録がありません。空欄から選んでください。</p>}
          </section>
        );
      })}
    </div>
  );
}

function CompatEdit({ staff, value, onSave, onCancel }: { staff: { id: string; short: string }[]; value?: Compat; onSave: (ok: Compat['ok'], memo: string) => void; onCancel: () => void }) {
  const [ok, setOk] = useState<Compat['ok']>(() => ({ ...value?.ok }));
  const [memo, setMemo] = useState(value?.memo ?? '');
  const set = (id: string, x: 'ok' | 'ng') => {
    const n = { ...ok };
    if (n[id] === x) delete n[id];
    else n[id] = x;
    setOk(n);
  };
  return (
    <div className="col tight">
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(172px,1fr))' }}>
        {staff.map((s) => (
          <div key={s.id} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <span className="grow">{s.short}</span>
            {(['ok', 'ng'] as const).map((x) => <button key={x} type="button" className={`btn icon`} style={ok[s.id] === x ? { background: x === 'ok' ? 'var(--main)' : 'var(--mut)', color: '#fff' } : undefined} aria-pressed={ok[s.id] === x} aria-label={`${s.short} ${x === 'ok' ? '○' : '×'}`} onClick={() => set(s.id, x)}>{x === 'ok' ? '○' : '×'}</button>)}
          </div>
        ))}
      </div>
      <label className="f">メモ<input type="text" value={memo} maxLength={300} placeholder="理由など、自由に書けます" onChange={(e) => setMemo(e.target.value)} /></label>
      <div className="row"><button type="button" className="btn" onClick={() => onSave(ok, memo.trim())}>この内容で確認する</button><button type="button" className="btn quiet" onClick={onCancel}>やめる</button></div>
    </div>
  );
}
