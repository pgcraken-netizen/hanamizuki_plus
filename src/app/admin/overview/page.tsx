'use client';
import './overview.css';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/components/admin/store';
import { Icon, Loading, Seg, call, errText } from '@/components/ui';
import { ranking, totalOf, type Measure, type Overview } from '@/lib/overview';
import { addMonths, jpMonth, mdw, monthOf } from '@/lib/time';

const MEASURES: { key: Measure; title: string; unit: string; note: string; tag: string }[] = [
  { key: 'visits', title: '訪問件数', unit: '件', note: '行程表の訪問の数です。2人で行く訪問は、それぞれ1件に数えます。', tag: '行程表' },
  { key: 'minutes', title: '訪問している時間', unit: '時間', note: '訪問の長さの合計です。移動と事務の時間は入りません。', tag: '行程表' },
  { key: 'km', title: '利用者様から利用者様への距離', unit: 'km', note: '訪問先を順番に直線で結んだ目安です。実際の道のりより短く、自宅からの行き帰りは入りません。', tag: '目安' },
  { key: 'carKm', title: '車で走った距離', unit: 'km', note: '予実記録に書かれた距離です。記録のない日は入りません。', tag: '予実記録' },
];
const n1 = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const m1 = (m: string) => `${Number(m.slice(5))}月`;

function Delta({ now, before, unit }: { now: number; before: number | null; unit: string }) {
  if (before === null) return <span className="mut">先月なし</span>;
  const d = Math.round((now - before) * 10) / 10;
  return <span className="mut num">{d === 0 ? '先月と同じ' : `先月より ${d > 0 ? '＋' : '−'}${n1(Math.abs(d))}${unit}`}</span>;
}

/** 6か月の増減。1色で、見ている月だけ濃くする */
function Trend({ o, m }: { o: Overview; m: (typeof MEASURES)[number] }) {
  const vals = o.months.map((x) => ({ x, has: m.key === 'carKm' ? totalOf(o, x, m.key) > 0 : o.made.includes(x), v: totalOf(o, x, m.key) }));
  const max = Math.max(1, ...vals.map((v) => v.v));
  const last = vals[vals.length - 1];
  return (
    <section className="card trend">
      <h3>{m.title}</h3>
      <div className="big"><b className="num">{last.has ? n1(last.v) : '―'}</b>{last.has && m.unit}</div>
      {last.has ? <Delta now={last.v} before={vals[4].has ? vals[4].v : null} unit={m.unit} /> : <span className="mut">{m.key === 'carKm' ? '記録がまだありません' : 'シフトがまだありません'}</span>}
      <div className="cols" role="img" aria-label={vals.map((v) => `${m1(v.x)} ${v.has ? `${n1(v.v)}${m.unit}` : 'なし'}`).join('、')}>
        {vals.map((v, i) => <div key={v.x} title={`${jpMonth(v.x)}　${v.has ? `${n1(v.v)}${m.unit}` : 'データなし'}`}><span className="num">{v.has ? Math.round(v.v).toLocaleString() : ''}</span><i className={i === 5 ? 'on' : ''} style={{ height: v.has ? `${Math.max(2, (v.v / max) * 84)}px` : 0 }} /><small>{m1(v.x)}</small></div>)}
      </div>
    </section>
  );
}

/** 月の距離の差は、小数を出しても読みにくいので丸める */
const key10 = (m: (typeof MEASURES)[number], perDay: boolean) => !perDay && m.unit === 'km';

function Rank({ o, month, m, perDay }: { o: Overview; month: string; m: (typeof MEASURES)[number]; perDay: boolean }) {
  const { rows, avg } = useMemo(() => ranking(o, month, m.key, perDay), [o, month, m.key, perDay]);
  const max = Math.max(1, avg, ...rows.map((r) => r.value));
  const at = (v: number) => `${(v / max) * 100}%`;
  return (
    <section className="card">
      <div className="row"><h2 className="grow" style={{ fontSize: 18 }}>{m.title}{perDay && '（1日あたり）'}</h2><span className="pill gray">{m.tag}</span></div>
      {rows.length ? <>
        <div className="rank">
          <div className="avg"><span /><span /><div><b style={{ left: at(avg) }} className={avg / max > 0.7 ? 'r' : ''}>平均 {n1(avg)}{m.unit}</b></div><span /></div>
          {rows.map((r, i) => {
            const gap = avg ? (r.value - avg) / avg : 0;
            const word = gap >= 0.2 ? '多め' : gap <= -0.2 ? '少なめ' : '';
            return (
              <div key={r.id} className="r" title={`${i + 1}位　${r.name}さん（${r.job}）　${n1(r.value)}${m.unit}　平均との差 ${r.value >= avg ? '＋' : '−'}${n1(Math.abs(r.value - avg))}${m.unit}`}>
                <span className="no num">{i + 1}</span><span className="nm">{r.name}</span>
                <div className="tr"><i style={{ width: at(r.value) }} /><u style={{ left: at(avg) }} /></div>
                <span className="v"><b className="num">{n1(r.value)}</b>{word && <em className={gap > 0 ? 'hi' : 'lo'}>{word}</em>}<small className="num">{r.before === null ? '' : `${r.value - r.before >= 0 ? '＋' : '−'}${(key10(m, perDay) ? Math.round(Math.abs(r.value - r.before)).toLocaleString() : n1(Math.abs(r.value - r.before)))}`}</small></span>
              </div>
            );
          })}
        </div>
        <p className="mut">{m.note}右はしの小さな数字は、先月との差です。</p>
      </> : <p className="mut" style={{ marginTop: 8 }}>{m.key === 'carKm' ? 'この月の予実記録に、車の距離がまだありません。' : m.key === 'km' || o.made.includes(month) ? 'この月の訪問がまだありません。' : 'この月のシフトがまだありません。'}</p>}
    </section>
  );
}

export default function Page() {
  const s = useStore();
  const { flush } = s;
  const [month, setMonth] = useState(() => {
    const m = monthOf(s.today);
    return s.allMonths.includes(m) ? m : (s.allMonths.filter((x) => x <= m).pop() ?? s.allMonths[0] ?? m);
  });
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [per, setPer] = useState<'sum' | 'day'>('sum');
  useEffect(() => {
    let dead = false;
    setError('');
    void flush().then(() => call<Overview>(`/api/admin/overview?month=${month}`)).then((r) => !dead && setO(r)).catch((e) => !dead && setError(errText(e)));
    return () => {
      dead = true;
    };
  }, [month, flush]);
  const name = (id: string) => `${o?.people.find((p) => p.id === id)?.name ?? ''}さん`;
  const now = o?.work[month] ?? {};
  const prev = o?.made.includes(addMonths(month, -1)) ? o.work[addMonths(month, -1)] : {};
  const counts = o ? ranking(o, month, 'visits', false) : null;
  const top = counts?.rows[0];
  const low = counts?.rows[counts.rows.length - 1];
  const longMax = Math.max(1, ...(o?.longDays.map((d) => d.km) ?? []));
  const stale = !!o && o.months[5] !== month;
  return (
    <>
      <div className="row">
        <h1>全体を見る</h1><div className="grow" />
        <button type="button" className="btn icon" aria-label="前の月" onClick={() => setMonth(addMonths(month, -1))}><Icon n="left" /></button>
        <strong style={{ fontSize: 19, minWidth: 120, textAlign: 'center' }}>{jpMonth(month)}</strong>
        <button type="button" className="btn icon" aria-label="次の月" onClick={() => setMonth(addMonths(month, 1))}><Icon n="right" /></button>
        <button type="button" className="btn sub noprint" onClick={() => print()}>印刷・PDF</button>
      </div>
      <p className="mut">仕事量と移動のかたよりを、月ごとにくらべる画面です。人の良し悪しではなく、助け合いを考える目安に使ってください。</p>
      {error ? <section className="card col"><p className="err">{error}</p></section> : !o || stale ? <Loading text="6か月分をまとめています" /> : <>
        <div className="trends">{MEASURES.map((m) => <Trend key={m.key} o={o} m={m} />)}</div>
        <section className="card col tight publish">
          <h2 style={{ fontSize: 18 }}>平準化のヒント</h2>
          {top && low && top.id !== low.id && <p>{m1(month)}の訪問は、平均が<strong>1人{n1(counts!.avg)}件</strong>です。いちばん多い{name(top.id)}は{n1(top.value)}件、いちばん少ない{name(low.id)}は{n1(low.value)}件で、差は{n1(top.value - low.value)}件です。</p>}
          {o.hints.map((h) => <p key={h.from}>出勤した日の1日あたりでは、<strong>{name(h.from)}が{n1(h.fromRate)}件、{name(h.to)}が{n1(h.toRate)}件</strong>です。月に{h.move}件ほど移すと同じくらいになります。{h.shared ? `${name(h.from)}が行くお宅のうち、${name(h.to)}と相性が ○ なのは${h.shared}名です。` : `${name(h.to)}と相性が ○ のお宅は、まだありません。相性の確認からお試しください。`}</p>)}
          {o.made.includes(month) && !o.hints.length && <p>同じ職種どうしの1日あたりの件数に、大きな差はありません。</p>}
          {!o.made.includes(month) && <p>この月のシフトは、まだ作っていません。</p>}
        </section>
        <div className="row"><h2 className="grow">職員ごとのランキングと平均</h2><Seg label="くらべ方" value={per} onChange={setPer} options={[['sum', '月の合計'], ['day', '1日あたり']]} /></div>
        <div className="ranks">{MEASURES.map((m) => <Rank key={m.key} o={o} month={month} m={m} perDay={per === 'day'} />)}</div>
        <div className="col" style={{ gap: 16 }}>
          <section className="card"><h2 style={{ fontSize: 18 }}>移動が長い日</h2>
            {o.longDays.length ? <div className="rank long">{o.longDays.map((d) => <div key={`${d.staffId}${d.date}`} className="r" title={d.stops.map((x) => `${x}様`).join(' → ')}><span className="nm">{mdw(d.date)}<br />{name(d.staffId)}</span><div><div className="tr"><i style={{ width: `${(d.km / longMax) * 100}%` }} /></div><small>{d.stops.map((x) => `${x.split(/[\s　]/)[0]}様`).join('→')}</small></div><span className="v"><b className="num">{n1(d.km)}</b><small>km</small></span></div>)}</div> : <p className="mut">まだありません。</p>}
            <p className="mut">直線で結んだ目安です。{o.noPlace > 0 && `地図の場所がまだの${o.noPlace}名は入っていません。`}</p></section>
          <section className="card"><h2 style={{ fontSize: 18, marginBottom: 6 }}>数字の一覧</h2>
            <div style={{ overflowX: 'auto' }}><table className="table ov"><thead><tr><th>職員</th><th>訪問</th><th>先月との差</th><th>出勤</th><th>1日あたり</th><th>{s.settings.busyCount}件以上の日</th><th>変更があった日</th><th>予実記録</th></tr></thead><tbody>
              {o.people.filter((p) => now[p.id]).map((p) => {
                const w = now[p.id];
                const b = prev[p.id];
                return <tr key={p.id}><td><strong>{p.name}</strong><br /><small className="mut">{p.job}</small></td><td>{w.visits}件</td><td>{b ? `${w.visits - b.visits >= 0 ? '＋' : '−'}${Math.abs(w.visits - b.visits)}` : '―'}</td><td>{w.days}日</td><td>{n1(w.visits / Math.max(1, w.days))}件</td><td>{w.busy}日</td><td>{w.changed}日</td><td>{w.due ? `${w.recorded}/${w.due}日` : '―'}</td></tr>;
              })}
            </tbody></table></div></section>
        </div>
      </>}
    </>
  );
}
