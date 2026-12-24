'use client';
import { CompatCheck } from '@/components/admin/CompatCheck';
import { useStore } from '@/components/admin/store';
import { Icon } from '@/components/ui';
import { addMonths, jpMonth } from '@/lib/time';

export default function Page() {
  const s = useStore();
  return (
    <>
      <div className="row">
        <button type="button" className="btn icon" aria-label="前の月" onClick={() => s.setMonth(addMonths(s.month, -1))}><Icon n="left" /></button>
        <h1>{jpMonth(s.month)}</h1>
        <button type="button" className="btn icon" aria-label="次の月" onClick={() => s.setMonth(addMonths(s.month, 1))}><Icon n="right" /></button>
      </div>
      {s.ctx.docs[s.month] ? <CompatCheck month={s.month} /> : <section className="card"><p>この月の表がまだありません。「毎月のシフト」で表を作ると、相性を確認できます。</p></section>}
    </>
  );
}
