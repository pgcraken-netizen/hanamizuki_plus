'use client';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon, useSay } from '@/components/ui';
import { CHEER, FLOW, GUIDES, HELPER, MENU, REST, TROUBLES, hereSteps, type FlowStep, type GuideStep } from '@/lib/guide';
import { REST_MIN, isStuck, keep, type Mark, type Sign } from '@/lib/stuck';
import { Mascot, type Pose } from './Mascot';

/* ---------- 出す・消す（この端末だけの設定） ---------- */

const KEY = 'hana-helper';
const EVENT = 'hana-helper';
let memory: string | null = null;
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
};
/** on=出す、off=消す。はじめての端末では null（あいさつをする） */
function write(v: 'on' | 'off') {
  memory = v;
  try {
    localStorage.setItem(KEY, v);
  } catch { /* 保存できない端末では、開いている間だけ覚える */ }
  dispatchEvent(new Event(EVENT));
}
const subscribe = (f: () => void) => {
  addEventListener(EVENT, f);
  addEventListener('storage', f);
  return () => {
    removeEventListener(EVENT, f);
    removeEventListener('storage', f);
  };
};
const useHelper = () => useSyncExternalStore(subscribe, read, () => 'off');

export function HelperSwitch() {
  const on = useHelper() !== 'off';
  return <button type="button" className="call" aria-pressed={on} onClick={() => write(on ? 'off' : 'on')}><Icon n="heart" />{HELPER}<small>{on ? '出ています' : 'お休み中'}</small></button>;
}

/** 確定できたときなどの、よろこぶ姿。消しているときは花の印にする */
export function Cheer({ size = 84 }: { size?: number }) {
  return useHelper() !== 'off' ? <Mascot pose="cheer" size={size} /> : <img src="/flower.png" alt="" width={56} style={{ animation: 'bloom .8s ease-out' }} />;
}

/* ---------- 指す場所 ---------- */

const seen = (e: Element) => {
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !e.closest('.hp, dialog');
};
const find = (sel: string, has = '') => [...document.querySelectorAll(sel)].find((e) => (e.textContent ?? '').includes(has) && seen(e)) ?? null;
const flowNow = () => (document.querySelector<HTMLElement>('.flow')?.dataset.step as FlowStep | undefined) ?? null;

/** 今の画面で指すもの。画面や手順が違うときは、そこへ行くボタンを先に指す */
function aim(s: GuideStep, path: string): { el: Element | null; lead: string } {
  if (s.at && s.at !== path) return { el: find(`.side nav a[href="${s.at}"]`), lead: `まず、メニューの「${MENU[s.at]}」を押してください。` };
  if (s.flow && flowNow() !== s.flow) {
    const el = find('.flow button', FLOW[s.flow].slice(1));
    if (!el) return { el: find('.main .btn.big', '始める'), lead: 'まず、つくる月を選んで「シフトづくりを始める」を押してください。' };
    return (el as HTMLButtonElement).disabled ? { el: null, lead: '' } : { el, lead: `まず、上の「${FLOW[s.flow]}」を押してください。` };
  }
  return { el: s.sel ? find(s.sel, s.has) : null, lead: '' };
}

/* ---------- 本体 ---------- */

type View = { k: 'menu' } | { k: 'trouble' } | { k: 'talk'; text: string; ask?: boolean } | { k: 'tour'; title: string; steps: GuideStep[]; n: number };
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function Helper() {
  const state = useHelper();
  return state === 'off' ? null : <Body first={state === null} />;
}

function Body({ first }: { first: boolean }) {
  const path = usePathname();
  const say = useSay();
  const [view, setView] = useState<View | null>(null);
  const [pose, setPose] = useState<Pose>('idle');
  const [lead, setLead] = useState('');
  const [lost, setLost] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const marks = useRef<Mark[]>([]);
  const rested = useRef(0);
  const shown = useRef<Element | null>(null);
  const live = useRef({ view, path });
  live.current = { view, path };
  const step = view?.k === 'tour' ? view.steps[view.n] : null;

  const show = useCallback((v: View | null, p: Pose = 'idle') => {
    setView(v);
    setPose(p);
  }, []);
  const close = useCallback(() => show(null), [show]);
  const dance = useCallback((text: string, ask = false) => show({ k: 'talk', text, ask }, pick<Pose>(['dance', 'spin', 'roll'])), [show]);

  // はじめての端末では、一度だけあいさつする
  useEffect(() => {
    if (!first) return;
    const id = setTimeout(() => {
      if (document.querySelector('dialog[open]')) return;
      show({ k: 'talk', text: `はじめまして、花みずきの花の精「${HELPER}」です。使い方で困ったら、いつでも私を押してくださいね。` }, 'wave');
      write('on');
    }, 1200);
    return () => clearTimeout(id);
  }, [first, show]);

  // 踊りや短い一言は、しばらくしたら自分で引っこむ
  useEffect(() => {
    if (view?.k !== 'talk') return;
    const id = setTimeout(close, 16_000);
    return () => clearTimeout(id);
  }, [view, close]);

  // 手が止まっていそうなときに、ひょっこり出て踊る
  const note = useCallback((kind: Sign) => {
    const now = Date.now();
    marks.current = [...keep(marks.current, now), { t: now, kind }];
    if (live.current.view || now - rested.current < REST_MIN * 60_000 || !isStuck(marks.current, now)) return;
    rested.current = now;
    marks.current = [];
    setTimeout(() => {
      if (!live.current.view && !document.querySelector('dialog[open]')) dance(pick(REST), true);
    }, 700);
  }, [dance]);
  useEffect(() => {
    let last = Date.now();
    const awake = () => { last = Date.now(); };
    const click = (e: MouseEvent) => {
      const t = e.target as Element;
      if (t.closest('.hp')) return;
      const hit = t.closest('button, a, input, select, textarea, label, summary, tr.click, [role=button], .mapbox');
      if (!hit) note('miss');
      else if (hit.textContent?.includes('元に戻す')) note('undo');
      else if (hit.closest('.flow, .side nav')) note('move');
    };
    const bad = () => note('error');
    const key = (e: KeyboardEvent) => {
      awake();
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close();
    };
    // 5分ほど手が止まったら、だまって少しだけ踊る（吹き出しは出さず、じゃまをしない）
    let danced = 0;
    const timer = setInterval(() => {
      if (document.hidden || live.current.view || Date.now() - last < 300_000 || danced === last) return;
      danced = last;
      setPose(pick<Pose>(['dance', 'roll']));
      setTimeout(() => { if (!live.current.view) setPose('idle'); }, 9000);
    }, 10_000);
    addEventListener('click', click, true);
    addEventListener('pointermove', awake, { passive: true });
    addEventListener('keydown', key);
    addEventListener('hana-bad', bad);
    return () => {
      clearInterval(timer);
      removeEventListener('click', click, true);
      removeEventListener('pointermove', awake);
      removeEventListener('keydown', key);
      removeEventListener('hana-bad', bad);
    };
  }, [note, close]);

  // 置き場所を決める。案内中は指すボタンのそばへ行き、ボタンを隠さない所に立つ
  const place = useCallback(() => {
    const b = box.current;
    if (!b) return;
    const { view: v, path: at } = live.current;
    const s = v?.k === 'tour' ? v.steps[v.n] : null;
    const W = document.documentElement.clientWidth;
    const H = innerHeight;
    const w = b.offsetWidth;
    const h = b.offsetHeight;
    const foot = document.querySelector('.nextbar') ? 84 : 14;
    let x = v ? W - w - (v.k === 'talk' ? 34 : 12) : W - (W > 820 ? 66 : 50);
    let y = H - h - foot;
    const r0 = ring.current;
    const t = s ? aim(s, at) : null;
    if (s) {
      setLead(t!.lead);
      setLost(!t!.el && !!s.sel);
    }
    if (t?.el) {
      if (shown.current !== t.el) {
        shown.current = t.el;
        t.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      const r = t.el.getBoundingClientRect();
      const mid = (lo: number, n: number, hi: number) => Math.max(lo, Math.min(n, hi));
      const cx = mid(8, (r.left + r.right) / 2 - w / 2, W - w - 8);
      const cy = mid(8, (r.top + r.bottom) / 2 - h / 2, H - h - 8);
      const spots: [number, number][] = [[cx, r.bottom + 18], [r.right + 18, cy], [r.left - w - 18, cy], [cx, r.top - h - 18]];
      const free = spots.find(([a, c]) => a >= 8 && c >= 8 && a + w <= W - 8 && c + h <= H - 8);
      if (free) [x, y] = free;
      else if (r.bottom > y && r.right > x) y = Math.max(8, r.top - h - 18);
      if (r0) {
        r0.style.display = 'block';
        r0.style.transform = `translate(${r.left - 8}px, ${r.top - 8}px)`;
        r0.style.width = `${r.width + 16}px`;
        r0.style.height = `${r.height + 16}px`;
      }
      // 近いほうの腕で、ボタンのまん中を指す
      const dx = (r.left + r.right) / 2 - (x + w - 56);
      const dy = (r.top + r.bottom) / 2 - (y + h - 50);
      const deg = (Math.atan2(dy, Math.abs(dx)) * 180) / Math.PI - 39;
      b.style.setProperty('--ar', dx >= 0 ? `${deg}deg` : '0deg');
      b.style.setProperty('--al', dx < 0 ? `${-deg}deg` : '0deg');
    } else {
      shown.current = null;
      if (r0) r0.style.display = 'none';
    }
    b.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, []);
  useLayoutEffect(() => {
    place();
    const id = setInterval(place, view?.k === 'tour' ? 160 : 700);
    addEventListener('resize', place);
    addEventListener('scroll', place, { passive: true });
    return () => {
      clearInterval(id);
      removeEventListener('resize', place);
      removeEventListener('scroll', place);
    };
  }, [place, view, path, lead, lost]);

  const tour = (title: string, steps: GuideStep[], n = 0) => {
    shown.current = null;
    show({ k: 'tour', title, steps, n }, 'point');
  };
  const here = () => tour(path === '/admin' && flowNow() ? `${FLOW[flowNow()!]}の使い方` : `${MENU[path] ?? 'この画面'}の使い方`, hereSteps(path, flowNow()));
  const bye = () => {
    write('off');
    say(`${HELPER}はお休みします。メニューの「${HELPER}」で、また出てきます`);
  };
  const x = <button type="button" className="close" aria-label="吹き出しを閉じる" onClick={close}><Icon n="x" size={18} w={2.2} /></button>;

  return (
    <>
      {step && <div ref={ring} className="hp-ring" style={{ display: 'none' }} />}
      <div ref={box} className="hp">
        {view && <section className="hp-say" key={view.k} aria-label={`${HELPER}の吹き出し`}>
          {view.k === 'menu' && <>
            <div className="row" style={{ flexWrap: 'nowrap' }}><h3 className="grow">何をお手伝いしましょう？</h3>{x}</div>
            <ul className="hp-menu">
              <li><button type="button" className="first" onClick={here}><Icon n="right" size={18} />今の画面の使い方</button></li>
              {GUIDES.map((g) => <li key={g.id}><button type="button" onClick={() => tour(g.title, g.steps)}><Icon n={({ first: 'people', month: 'cal', begin: 'car', urgent: 'swap' } as const)[g.id as 'first'] ?? 'right'} size={18} />{g.title}</button></li>)}
              <li><button type="button" onClick={() => show({ k: 'trouble' })}><Icon n="bell" size={18} />困ったとき</button></li>
              <li><button type="button" onClick={() => dance(pick(CHEER))}><Icon n="heart" size={18} />ちょっと踊って</button></li>
            </ul>
          </>}
          {view.k === 'trouble' && <>
            <div className="row" style={{ flexWrap: 'nowrap' }}><h3 className="grow">どんなことで困っていますか？</h3>{x}</div>
            <ul className="hp-menu">{TROUBLES.map(([t, s]) => <li key={t}><button type="button" onClick={() => tour(t, [s])}>{t}</button></li>)}</ul>
            <div><button type="button" className="btn quiet" onClick={() => show({ k: 'menu' })}>もどる</button></div>
          </>}
          {view.k === 'talk' && <>
            <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><p className="grow" role="status">{view.text}</p>{x}</div>
            <div className="row">{view.ask ? <button type="button" className="btn" onClick={here}>この画面の使い方を見る</button> : <button type="button" className="btn sub" onClick={() => show({ k: 'menu' })}>使い方を聞く</button>}</div>
          </>}
          {view.k === 'tour' && step && <>
            <div className="row" style={{ flexWrap: 'nowrap' }}><h3 className="grow">{view.title}</h3>{view.steps.length > 1 && <span className="mut num">{view.n + 1} / {view.steps.length}</span>}{x}</div>
            <p role="status">{lead ? <strong>{lead}</strong> : step.text}</p>
            {!lead && lost && <p className="mut">このボタンは、今の画面には出ていません。必要なときに出てきます。</p>}
            <div className="row">
              {view.n > 0 && <button type="button" className="btn quiet" onClick={() => tour(view.title, view.steps, view.n - 1)}>前へ</button>}
              <div className="grow" />
              {view.n < view.steps.length - 1 ? <button type="button" className="btn" onClick={() => tour(view.title, view.steps, view.n + 1)}>次へ</button> : <button type="button" className="btn" onClick={() => show({ k: 'talk', text: 'できそうですか？　また困ったら、いつでも呼んでくださいね。' }, 'cheer')}>わかった</button>}
            </div>
          </>}
        </section>}
        <div className={`hp-me${view || pose !== 'idle' ? '' : ' peek'}`}>
          <button type="button" aria-label={view ? `${HELPER}のメニュー` : `${HELPER}に使い方を聞く`} title={view ? undefined : '押すと、使い方を案内します'} onClick={() => (view?.k === 'menu' ? close() : show({ k: 'menu' }))}><Mascot pose={pose} size={view ? 100 : 92} /></button>
          <button type="button" className="hp-off" aria-label={`${HELPER}を消す`} title={`${HELPER}を消す`} onClick={bye}><Icon n="x" size={15} w={2.6} /></button>
        </div>
      </div>
    </>
  );
}
