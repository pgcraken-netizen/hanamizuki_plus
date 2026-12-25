'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { StaffView } from '@/lib/staffView';
import { mondayOf, monthOf, stampJst, todayJst } from '@/lib/time';
import type { Change } from '@/lib/types';
import { Icon, Loading, Modal, call, errText, type IconName } from './ui';

interface StaffStore {
  token: string;
  view: StaffView;
  date: string;
  setDate: (d: string) => void;
  me: string | null;
  chooseMe: () => void;
}
const C = createContext<StaffStore | null>(null);
export const useStaff = () => useContext(C)!;

const TABS: [string, string, IconName][] = [['', '今日', 'home'], ['/week', '行程表', 'table'], ['/map', '地図', 'map'], ['/record', '予実記録', 'pen']];
const KEY = 'hana-me';
/** 本人用リンクを開いた端末が覚える、自宅を受け取るための鍵 */
const HOME = 'hana-home';
export function homeOf(me: string): string | null {
  try {
    const [id, key] = (localStorage.getItem(HOME) ?? '').split('\n');
    return id === me && key ? key : null;
  } catch {
    return null;
  }
}
const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export function StaffFrame({ children }: { children: ReactNode }) {
  const { token } = useParams<{ token: string }>();
  const path = usePathname();
  const [view, setView] = useState<StaffView | null>(null);
  const [error, setError] = useState('');
  const [date, setD] = useState('');
  const [me, setMe] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const base = `/s/${token}`;

  const load = useCallback(async (d: string) => {
    try {
      setView(await call<StaffView>(`/api/s/${encodeURIComponent(token)}/view?d=${d}`));
      setError('');
    } catch (e) {
      setError(errText(e));
    }
  }, [token]);
  useEffect(() => {
    const d = new URLSearchParams(location.search).get('d');
    const first = isDate(d) ? d : todayJst();
    setD(first);
    void load(first);
    // 本人用リンク（#me=職員.鍵）。鍵はアドレス欄に残さない
    const own = /^#me=(.+)\.([\w-]{20,})$/.exec(location.hash);
    try {
      if (own) {
        localStorage.setItem(KEY, decodeURIComponent(own[1]));
        localStorage.setItem(HOME, `${decodeURIComponent(own[1])}\n${own[2]}`);
        history.replaceState(history.state, '', location.pathname + location.search);
      }
      setMe(localStorage.getItem(KEY));
    } catch { /* 名前を覚えられない端末では、毎回選んでもらう */ }
  }, [load]);
  // 開きっぱなしの画面に戻ったとき、新しい表にする
  useEffect(() => {
    const f = () => document.visibilityState === 'visible' && date && void load(date);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [date, load]);

  const setDate = useCallback((d: string) => {
    if (!isDate(d)) return;
    setD(d);
    if (monthOf(d) !== monthOf(date)) void load(d);
  }, [date, load]);
  const current = useMemo(() => {
    if (!view) return [];
    const t = view.docs[monthOf(view.today)] ?? Object.values(view.docs).pop();
    return Object.keys(view.names.staff).filter((id) => t?.roster[id]).sort((a, b) => view.names.staff[a].sort - view.names.staff[b].sort);
  }, [view]);
  const meOk = me && view?.names.staff[me] ? me : null;
  const store = useMemo(() => (view && date ? { token, view, date, setDate, me: meOk, chooseMe: () => setAsking(true) } : null), [token, view, date, setDate, meOk]);
  const pick = (id: string) => {
    setMe(id);
    setAsking(false);
    try {
      localStorage.setItem(KEY, id);
    } catch { /* 同上 */ }
  };

  return (
    <>
      <header className="sthead">
        <Link href={base}><img src="/logo.png" alt="訪問看護ステーション 花みずきプラス" /></Link>
        {current.length > 0 && <button type="button" className="who" onClick={() => setAsking(true)}>{meOk ? `${view!.names.staff[meOk].short}さん` : 'お名前を選ぶ'}<Icon n="down" size={18} /></button>}
      </header>
      {store ? (
        <C.Provider value={store}>
          {error && <div className="staff" style={{ paddingBottom: 14 }}><p className="err">{error}</p></div>}
          {children}
          <nav className="tabs" aria-label="メニュー">{TABS.map(([p, t, i]) => <Link key={p} href={`${base}${p}`} aria-current={path === `${base}${p}` ? 'page' : undefined}><span><Icon n={i} /></span>{t}</Link>)}</nav>
        </C.Provider>
      ) : error ? <div className="staff"><section className="card col"><h2>開けませんでした</h2><p>{error}</p><button type="button" className="btn" onClick={() => location.reload()}>もう一度開く</button></section></div> : <Loading />}
      {asking && view && <Modal title="お名前を選んでください" onClose={() => setAsking(false)}>
        <p className="mut">この端末が覚えるので、次からは選ばなくて大丈夫です。</p>
        <div className="choice">{current.map((id) => <button key={id} type="button" aria-pressed={id === meOk} onClick={() => pick(id)}>{view.names.staff[id].short}さん</button>)}</div>
      </Modal>}
    </>
  );
}

/** 選んだ人に関わる、これからの変更 */
export function myChanges(view: StaffView, me: string, from: string, to = '9999'): Change[] {
  return view.updates.flatMap((u) => u.changes).filter((c) => {
    if (c.type === 'roster') return false;
    const mine = c.before?.staffId === me || c.after?.staffId === me;
    const days = [c.before?.date, c.after?.date].filter((d): d is string => !!d);
    return mine && days.some((d) => d >= from && d <= to);
  });
}

export function UpdateStamp({ view, date }: { view: StaffView; date: string }) {
  const u = view.updates.find((x) => x.month === monthOf(date)) ?? view.updates.find((x) => x.month === monthOf(mondayOf(date)));
  return u ? <p className="mut">{stampJst(u.at)} 更新　{u.by}さん</p> : null;
}
