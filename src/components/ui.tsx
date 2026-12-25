'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const IC = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  table: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 9h16M10 9v11',
  map: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  cal: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM8 3v5M16 3v5M4 11h16',
  ahead: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM8 3v5M16 3v5M8 14.500h7M12.500 11.500l3 3-3 3',
  chart: 'M4 20h16M7 20v-7M12 20V5M17 20v-10',
  heart: 'M12 20S4 15 4 9.5A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.500C20 15 12 20 12 20z',
  people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3 20c0-3.500 2.500-6 6-6s6 2.500 6 6M16 4.500a3.500 3.500 0 0 1 0 6M18 14.500c2 .8 3 2.900 3 5.500',
  car: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', check: 'M5 12.500l4.500 4.500L19 7.500', down: 'M6 9l6 6 6-6',
  swap: 'M4 8h14l-3-3M20 16H6l3 3', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-1',
  gear: 'M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100',
  mic: 'M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4', copy: 'M9 9h10v11H9zM5 15V4h10', out: 'M12 4v11M8 11l4 4 4-4M5 20h14',
} as const;
export type IconName = keyof typeof IC;

export function Icon({ n, size = 22, w = 1.8 }: { n: IconName; size?: number; w?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
      <path d={IC[n]} />
    </svg>
  );
}

export function Loading({ text = '読み込んでいます' }: { text?: string }) {
  return (
    <div className="loading" role="status">
      <img src="/flower.png" alt="" />
      {text}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { wide?: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className={`modal${wide ? ' wide' : ''}`} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="top">
        <h2 className="grow">{title}</h2>
        <button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}><Icon n="x" /></button>
      </div>
      <div className="in col">{children}</div>
    </dialog>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

/* ---------- 知らせと通信 ---------- */

interface Toast { text: string; bad: boolean; n: number }
const Say = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useSay = () => useContext(Say);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<Toast | null>(null);
  const say = useCallback((text: string, bad = false) => setT((o) => ({ text, bad, n: (o?.n ?? 0) + 1 })), []);
  useEffect(() => {
    if (!t) return;
    // お助けキャラクターが、続けて困っていないかを見る
    if (t.bad) dispatchEvent(new Event('hana-bad'));
    const id = setTimeout(() => setT(null), t.bad ? 7000 : 3200);
    return () => clearTimeout(id);
  }, [t]);
  return (
    <Say.Provider value={say}>
      {children}
      {t && <div key={t.n} className={`toast${t.bad ? ' bad' : ''}`} role={t.bad ? 'alert' : 'status'}>{t.bad ? <span className="mark red">!</span> : <img src="/flower.png" alt="" />}{t.text}</div>}
    </Say.Provider>
  );
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function call<T = { ok: true }>(url: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, body === undefined ? { method, cache: 'no-store' } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('つながりにくいようです。電波のよい所でもう一度お試しください', 0);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? 'うまく処理できませんでした。少し待ってからもう一度お試しください', res.status);
  return json as T;
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : 'うまく処理できませんでした');

/** 押している間は二度押しできないボタンの処理 */
export function useBusy() {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) say(ok);
      return true;
    } catch (e) {
      say(errText(e), true);
      return false;
    } finally {
      setBusy(false);
    }
  }, [say]);
  return [busy, run] as const;
}

export async function copyText(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch {
    return false;
  }
}
