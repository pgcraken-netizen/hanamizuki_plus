'use client';
import type { Warning } from '@/lib/engine';

export function Warnings({ list, onPick }: { list: Warning[]; onPick?: (w: Warning) => void }) {
  if (!list.length) return <p style={{ marginTop: 8 }}>気になるところはありません。</p>;
  return (
    <ul className="warns" style={{ marginTop: 8 }}>
      {list.map((w, i) => {
        const inner = <><strong className={`mark ${w.level}`}>{w.level === 'info' ? 'i' : '!'}</strong><span>{w.text}</span></>;
        return <li key={i}>{onPick && w.date ? <button type="button" onClick={() => onPick(w)}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
  );
}

export const KINDS: [Warning['type'], string][] = [['open', '担当がまだの訪問'], ['overlap', '時間の重なり'], ['off', 'お休み・時間外の訪問'], ['ng', '相性が × の組み合わせ'], ['license', '資格が条件と違う訪問'], ['busy', '件数が多い日'], ['check', '確認の印がある訪問']];
