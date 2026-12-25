'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, call, errText, useSay } from '@/components/ui';
import { applyEdit, reverseEdit, type Edit } from '@/lib/ahead';
import { applyOps, buildNames, diffOps, opMonth, type Ctx } from '@/lib/engine';
import { addMonths } from '@/lib/time';
import type { Ahead, Client, MonthDoc, MonthRow, Names, Op, Settings, Staff, Vehicle } from '@/lib/types';

interface Boot {
  admin: { id: string; name: string; login: string };
  today: string;
  month: string;
  staff: Staff[];
  clients: Client[];
  vehicles: Vehicle[];
  settings: Settings;
  holidays: Record<string, string>;
  months: MonthRow[];
  allMonths: string[];
  ahead: Ahead[];
  published: Record<string, MonthDoc>;
}

interface Place { id: string; lat: number; lng: number }

interface Store extends Boot {
  ctx: Ctx;
  names: Names;
  rows: Record<string, MonthRow>;
  saving: 'saved' | 'saving' | 'failed';
  canUndo: boolean;
  setMonth: (m: string) => void;
  /** 表を変える。画面にすぐ出し、裏で保存する */
  edit: (ops: Op[]) => void;
  undo: () => void;
  reload: () => Promise<void>;
  /** 住所から地図の場所を探しているところ。failed は住所検索につながらなかったとき */
  finding: { done: number; total: number; failed: boolean };
  /** 先の予定を変えて保存する。画面にすぐ出し、だめなら元に戻す */
  saveAhead: (e: Edit) => Promise<void>;
  /** 先の予定の画面が読んだ、長い期間の分に入れかえる */
  setAhead: (list: Ahead[]) => void;
  /** 見つからなかった方も含めて、もう一度探す */
  findAgain: () => void;
  /** 地図の場所を画面に反映する（保存は呼ぶ側） */
  setPlaces: (pins: Place[]) => void;
  /** まだ送っていない変更を送り終えるまで待つ */
  flush: () => Promise<void>;
}

const C = createContext<Store | null>(null);
export const useStore = () => useContext(C)!;

export function StoreProvider({ children, fallback }: { children: ReactNode; fallback: (error: string) => ReactNode }) {
  const say = useSay();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [error, setError] = useState('');
  const [docs, setDocs] = useState<Record<string, MonthDoc>>({});
  const [saving, setSaving] = useState<Store['saving']>('saved');
  const [undoStack, setUndo] = useState<Record<string, Op[]>[]>([]);
  const live = useRef(docs);
  const revs = useRef<Record<string, number>>({});
  const queue = useRef<{ month: string; ops: Op[] }[]>([]);
  const running = useRef<Promise<void> | null>(null);
  const seq = useRef(0);

  const put = useCallback((d: Record<string, MonthDoc>) => {
    live.current = d;
    setDocs(d);
  }, []);

  const setPlaces = useCallback((pins: Place[]) => {
    const by = new Map(pins.map((p) => [p.id, p]));
    setBoot((b) => b && { ...b, clients: b.clients.map((c) => { const p = by.get(c.id); return p ? { ...c, lat: p.lat, lng: p.lng } : c; }) });
  }, []);

  const load = useCallback(async (month?: string) => {
    const n = ++seq.current;
    try {
      let m = month;
      if (!m) {
        try {
          m = sessionStorage.getItem('hana-month') ?? undefined;
        } catch { /* 保存できない端末では今月から始める */ }
      }
      let b = await call<Boot>(`/api/admin/bootstrap${m ? `?month=${m}` : ''}`);
      // はじめて開いたときは、これから作る月を出す
      if (!m && b.months.some((x) => x.month === b.month && x.publishedVersion)) b = await call<Boot>(`/api/admin/bootstrap?month=${addMonths(b.month, 1)}`);
      if (n !== seq.current) return;
      revs.current = Object.fromEntries(b.months.map((x) => [x.month, x.rev]));
      put(Object.fromEntries(b.months.map((x) => [x.month, x.doc])));
      aheadRef.current = b.ahead;
      setBoot(b);
      setError('');
      setUndo([]);
      try {
        sessionStorage.setItem('hana-month', b.month);
      } catch { /* 同上 */ }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) location.href = '/login';
      else setError(errText(e));
    }
  }, [put]);
  useEffect(() => void load(), [load]);

  // 住所があって地図の場所がない方を、裏で自動で探す。住所の検索は国土地理院で、住所だけを送る
  const [finding, setFinding] = useState<Store['finding']>({ done: 0, total: 0, failed: false });
  const tried = useRef(new Set<string>());
  const seeking = useRef(false);
  const [round, setRound] = useState(0);
  const clients = boot?.clients;
  const staff = boot?.staff;
  useEffect(() => {
    if (!clients || seeking.current) return;
    const by = new Map<string, string[]>();
    for (const c of clients) if (c.address && c.lat === null && !tried.current.has(c.address)) by.set(c.address, [...(by.get(c.address) ?? []), c.id]);
    // 職員の自宅も探す。本人の予実記録の地図にだけ使う
    const homes = new Map<string, string[]>();
    for (const x of staff ?? []) if (x.homeAddress && x.homeLat === null && !tried.current.has(x.homeAddress)) {
      homes.set(x.homeAddress, [...(homes.get(x.homeAddress) ?? []), x.id]);
      if (!by.has(x.homeAddress)) by.set(x.homeAddress, []);
    }
    if (!by.size) return;
    seeking.current = true;
    void (async () => {
      const all = [...by];
      let done = 0;
      let failed = false;
      setFinding({ done, total: all.length, failed });
      for (let i = 0; i < all.length && !failed; i += 6) {
        const part = all.slice(i, i + 6);
        try {
          const found = await Promise.all(part.map(async ([address, ids]) => {
            const { found } = await call<{ found: { lat: number; lng: number } | null }>(`/api/admin/geocode?q=${encodeURIComponent(address)}`);
            const pin = (id: string) => ({ id, lat: found!.lat, lng: found!.lng, address });
            return found ? { pins: ids.map(pin), homes: (homes.get(address) ?? []).map(pin) } : { pins: [], homes: [] };
          }));
          const got = found.flatMap((x) => x.pins);
          const home = new Map(found.flatMap((x) => x.homes).map((x) => [x.id, x]));
          if (got.length || home.size) await call('/api/admin/entity', { pins: got, homes: [...home.values()] }, 'PUT');
          if (home.size) setBoot((b) => b && { ...b, staff: b.staff.map((x) => { const h = home.get(x.id); return h ? { ...x, homeLat: h.lat, homeLng: h.lng } : x; }) });
          for (const [address] of part) tried.current.add(address);
          setPlaces(got);
        } catch {
          failed = true;
          // つながらないときに繰り返さない。「もう一度探す」か、開き直しで再開する
          for (const [address] of all) tried.current.add(address);
        }
        done += part.length;
        if (!failed) setFinding({ done, total: all.length, failed });
      }
      seeking.current = false;
      setFinding({ done: 0, total: 0, failed });
      // 探しているあいだに増えた方がいれば、続けて探す
      setRound((n) => n + 1);
    })();
  }, [clients, staff, round, setPlaces]);
  const findAgain = useCallback(() => {
    tried.current.clear();
    setRound((n) => n + 1);
  }, []);

  const aheadRef = useRef<Ahead[]>([]);
  const setAhead = useCallback((list: Ahead[]) => {
    aheadRef.current = list;
    setBoot((b) => b && { ...b, ahead: list });
  }, []);
  // 続けて直しても順番が入れかわらないよう、前の保存が終わってから次を送る
  const aheadWait = useRef<Promise<unknown>>(Promise.resolve());
  const saveAhead = useCallback(async (e: Edit) => {
    if (!e.put.length && !e.del.length) return;
    const back = reverseEdit(aheadRef.current, e);
    setAhead(applyEdit(aheadRef.current, e));
    const send = aheadWait.current.then(() => call('/api/admin/ahead', e));
    aheadWait.current = send.catch(() => {});
    try {
      await send;
    } catch (err) {
      setAhead(applyEdit(aheadRef.current, back));
      throw err;
    }
  }, [setAhead]);

  const pump = useCallback(() => {
    if (running.current) return running.current;
    running.current = (async () => {
      setSaving('saving');
      let fails = 0;
      while (queue.current.length) {
        const { month, ops } = queue.current[0];
        try {
          const r = await call<{ rev: number; doc?: MonthDoc }>('/api/admin/ops', { month, rev: revs.current[month] ?? 0, ops });
          queue.current.shift();
          fails = 0;
          revs.current[month] = r.rev;
          if (r.doc) {
            // ほかの管理者の変更と合わせた表に、まだ送っていない自分の変更を重ねる
            const rest = queue.current.filter((q) => q.month === month).flatMap((q) => q.ops);
            put({ ...live.current, [month]: applyOps(r.doc, rest) });
            say('ほかの管理者の変更も取り込みました');
          }
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            location.href = '/login';
            return;
          }
          if (++fails >= 3) {
            setSaving('failed');
            say(`まだ保存できていません。${errText(e)}`, true);
            return;
          }
          await new Promise((r) => setTimeout(r, 800 * fails));
        }
      }
      setSaving('saved');
    })().finally(() => (running.current = null));
    return running.current;
  }, [put, say]);

  const push = useCallback((ops: Op[], remember: boolean) => {
    const by: Record<string, Op[]> = {};
    for (const o of ops) {
      const m = opMonth(live.current, o);
      if (m && live.current[m]) (by[m] ??= []).push(o);
    }
    const next = { ...live.current };
    const back: Record<string, Op[]> = {};
    for (const [m, list] of Object.entries(by)) {
      next[m] = applyOps(next[m], list);
      back[m] = diffOps(next[m], live.current[m]);
      queue.current.push({ month: m, ops: list });
    }
    put(next);
    if (remember && Object.keys(back).length) setUndo((u) => [...u.slice(-49), back]);
    void pump();
  }, [pump, put]);

  const edit = useCallback((ops: Op[]) => push(ops, true), [push]);
  const editCompat = useCallback((ops: Op[], month: string) => {
    const next = { ...live.current, [month]: applyOps(live.current[month], ops) };
    const back = { [month]: diffOps(next[month], live.current[month]) };
    queue.current.push({ month, ops });
    put(next);
    setUndo((u) => [...u.slice(-49), back]);
    void pump();
  }, [pump, put]);

  const flush = useCallback(async () => {
    await pump();
    if (queue.current.length) throw new Error('まだ保存できていない変更があります。電波を確かめて、もう一度お試しください');
  }, [pump]);

  const undo = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndo((u) => u.slice(0, -1));
    const next = { ...live.current };
    for (const [m, ops] of Object.entries(last)) {
      if (!next[m]) continue;
      next[m] = applyOps(next[m], ops);
      queue.current.push({ month: m, ops });
    }
    put(next);
    void pump();
  }, [undoStack, put, pump]);

  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => {
      if (queue.current.length) e.preventDefault();
    };
    addEventListener('beforeunload', f);
    return () => removeEventListener('beforeunload', f);
  }, []);

  const value = useMemo<(Store & { editMonth: typeof editCompat }) | null>(() => {
    if (!boot) return null;
    return {
      ...boot,
      ctx: { staff: boot.staff, clients: boot.clients, docs, holidays: boot.holidays, settings: boot.settings, ahead: boot.ahead },
      names: buildNames(boot.staff, boot.clients),
      rows: Object.fromEntries(boot.months.map((m) => [m.month, m])),
      saving, canUndo: undoStack.length > 0, finding, findAgain, setPlaces, saveAhead, setAhead,
      setMonth: (m) => void flush().then(() => load(m)).catch((e) => say(errText(e), true)),
      edit, undo, flush, editMonth: editCompat,
      reload: async () => {
        await flush();
        await load(boot.month);
      },
    };
  }, [boot, docs, saving, undoStack.length, edit, undo, flush, load, say, editCompat, finding, findAgain, setPlaces, saveAhead, setAhead]);

  if (!value) return <>{fallback(error)}</>;
  return <C.Provider value={value}>{children}</C.Provider>;
}

/** 相性の確認など、日付のない操作を、月を決めて当てる */
export const useEditMonth = () => (useContext(C) as Store & { editMonth: (ops: Op[], month: string) => void }).editMonth;
