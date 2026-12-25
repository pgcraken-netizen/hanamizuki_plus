'use client';
import type * as L from 'leaflet';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { surnameInitial } from '@/lib/names';
import { hm } from '@/lib/time';
import type { Names, Visit } from '@/lib/types';

export interface Pin { key: string; lat: number; lng: number; color: string; big: string; small?: string; tip: string; kind: 'visit' | 'home' | 'station'; dim?: boolean; ring?: boolean; dragId?: string }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function html(p: Pin) {
  if (p.kind === 'home') return `<div class="pin"><svg viewBox="0 0 34 42"><path d="M3 18 17 5l14 13v15H3z" fill="#fff" stroke="${p.color}" stroke-width="3.5" stroke-linejoin="round"/></svg><b style="color:${p.color};top:23px">${esc(p.big)}</b></div>`;
  if (p.kind === 'station') return `<div class="pin"><svg viewBox="0 0 34 42"><circle cx="17" cy="21" r="14" fill="#fff" stroke="#C21A4B" stroke-width="3"/></svg><img src="/flower.png" alt="" class="fl"></div>`;
  return `<div class="pin"><svg viewBox="0 0 34 42"><path d="M17 41C17 41 32 26 32 16A15 15 0 0 0 2 16C2 26 17 41 17 41z" fill="${p.color}" stroke="${p.ring ? '#c4160a' : '#fff'}" stroke-width="${p.ring ? 4 : 2}"/></svg><b>${esc(p.big)}<small>${esc(p.small ?? '')}</small></b></div>`;
}

/** ピンの大きさ（図は 34×42 で描いてある） */
const W = 42;
const H = 52;
const K = W / 34;

/** 国土地理院の地図に、訪問先のピンを立てる */
export function MapView({ pins, onDrag, onPick, note }: { pins: Pin[]; note?: ReactNode; onDrag?: (id: string, lat: number, lng: number) => void; onPick?: (p: Pin) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<{ L: typeof L; map: L.Map; layer: L.LayerGroup } | null>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const cb = useRef({ onDrag, onPick });
  cb.current = { onDrag, onPick };

  useEffect(() => {
    let dead = false;
    void import('leaflet').then((mod) => {
      const Lf = (mod.default ?? mod) as typeof L;
      if (dead || !el.current) return;
      const m = Lf.map(el.current, { zoomControl: true, maxZoom: 18 }).setView([36.55, 139.88], 10);
      Lf.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>', maxZoom: 18 }).addTo(m);
      map.current = { L: Lf, map: m, layer: Lf.layerGroup().addTo(m) };
      setReady(true);
    });
    return () => {
      dead = true;
      map.current?.map.stop();
      map.current?.map.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    m.layer.clearLayers();
    // ピンが多いときは、重なりを減らすため少し小さくする
    m.map.getContainer().classList.toggle('many', pins.length > 60);
    // 同じ場所のピンは、少しずつずらして全部見えるようにする
    const at = new Map<string, number>();
    const total = new Map<string, number>();
    const spot = (p: Pin) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    for (const p of pins) total.set(spot(p), (total.get(spot(p)) ?? 0) + 1);
    for (const p of pins) {
      const k = spot(p);
      const i = at.get(k) ?? 0;
      at.set(k, i + 1);
      const n = total.get(k)!;
      const r = n > 1 ? 14 + n * 3 : 0;
      const a = (i / n) * Math.PI * 2;
      const mk = m.L.marker([p.lat, p.lng], {
        icon: m.L.divIcon({ className: '', html: html(p), iconSize: [W, H], iconAnchor: [W / 2 - Math.cos(a) * r, (p.kind === 'visit' ? 41 : 21) * K - Math.sin(a) * r] }),
        opacity: p.dim ? 0.25 : 1, zIndexOffset: p.dim ? -500 : p.kind === 'visit' ? 100 : 0, draggable: !!(cb.current.onDrag && p.dragId), title: p.tip, alt: p.tip, keyboard: true,
      });
      mk.bindTooltip(esc(p.tip));
      mk.on('click', () => cb.current.onPick?.(p));
      mk.on('dragend', () => { const q = mk.getLatLng(); cb.current.onDrag?.(p.dragId!, q.lat, q.lng); });
      mk.addTo(m.layer);
    }
    const key = pins.map((p) => p.key).join();
    if (pins.length && fitted.current !== key) {
      fitted.current = key;
      m.map.fitBounds(m.L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])).pad(0.05), { maxZoom: 14, animate: false, paddingTopLeft: [30, 58], paddingBottomRight: [30, 24] });
    }
  }, [pins, ready]);

  return (
    <div className="mapwrap">
      <div ref={el} className="mapbox" role="region" aria-label="地図" />
      {note && <div className="mapnote" role="status">{note}</div>}
    </div>
  );
}

export interface DayRow { id: string; name: string; color: string; visits: Visit[] }

export function dayRows(visits: Visit[], names: Names): DayRow[] {
  const by = new Map<string, Visit[]>();
  for (const v of visits) if (v.kind === 'visit' && v.staffId) by.set(v.staffId, [...(by.get(v.staffId) ?? []), v]);
  return [...by].map(([id, list]) => ({ id, name: names.staff[id]?.short ?? '', color: names.staff[id]?.color ?? '#475569', visits: list.sort((a, b) => a.start - b.start) })).sort((a, b) => (names.staff[a.id]?.sort ?? 0) - (names.staff[b.id]?.sort ?? 0));
}

/** 1日の訪問を、職員の色と回る順の番号が入ったピンにする */
export function visitPins(rows: DayRow[], names: Names, places: Record<string, { lat: number; lng: number }>, only: string | null, drag = false): { pins: Pin[]; missing: string[] } {
  const pins: Pin[] = [];
  const missing = new Set<string>();
  for (const r of rows) {
    if (only && only !== r.id) continue;
    r.visits.forEach((v, i) => {
      const p = places[v.clientId ?? ''];
      const c = names.clients[v.clientId ?? '']?.name ?? '';
      if (p) pins.push({ key: v.id, ...p, color: r.color, big: String(i + 1), small: surnameInitial(r.name), tip: `${r.name} ${i + 1}番目　${hm(v.start)} ${c}様`, kind: 'visit', ...(drag ? { dragId: v.clientId! } : {}) });
      else missing.add(v.clientId ?? '');
    });
  }
  return { pins, missing: [...missing] };
}

export function CountBars({ rows, only, onPick }: { rows: DayRow[]; only: string | null; onPick: (id: string | null) => void }) {
  const max = useMemo(() => Math.max(1, ...rows.map((r) => r.visits.length)), [rows]);
  if (!rows.length) return <p>この日の訪問はありません。</p>;
  return (
    <div className="bars">
      {rows.map((r) => (
        <button key={r.id} type="button" aria-pressed={only === r.id} onClick={() => onPick(only === r.id ? null : r.id)}>
          <span>{r.name}</span><i style={{ background: r.color, width: `${(r.visits.length / max) * 100}%` }} /><span className="num">{r.visits.length}件</span>
        </button>
      ))}
    </div>
  );
}
