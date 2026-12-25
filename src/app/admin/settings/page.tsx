'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ImportKoutei } from '@/components/admin/ImportKoutei';
import { useStore } from '@/components/admin/store';
import { Icon, Modal, call, copyText, useBusy, useSay } from '@/components/ui';
import { monthOf, stampJst } from '@/lib/time';
import type { Settings } from '@/lib/types';

interface Info { admins: { id: string; login: string; name: string }[]; log: { at: string; by: string; action: string; detail: string }[] }
interface Backup { id: number; day: string; note: string; at: string; size: number }

export default function Page() {
  const s = useStore();
  const [info, setInfo] = useState<Info | null>(null);
  const [, run] = useBusy();
  const load = useCallback(() => run(async () => setInfo(await call<Info>('/api/admin/settings'))), [run]);
  useEffect(() => void load(), [load]);
  return (
    <>
      <h1>設定</h1>
      <Share />
      <OwnLinks />
      <Import />
      <Station key={s.settings.stationName + s.settings.stationLat} />
      <Backups />
      {info && <Admins info={info} reload={load} />}
      {info && <section className="card"><details><summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--head)', minHeight: 36 }}>管理者の操作の記録</summary>{info.log.map((l, i) => <p key={i} className="small">{stampJst(l.at)}　{l.by}　{l.action}</p>)}</details></section>}
    </>
  );
}

function Share() {
  const s = useStore();
  const say = useSay();
  const [busy, run] = useBusy();
  const [ask, setAsk] = useState(false);
  const url = `${location.origin}/s/${s.settings.shareToken}`;
  return (
    <section className="card col">
      <h2>従業員の閲覧用アドレス</h2>
      <p>このアドレスを知っている人は、ログインなしでシフトを見て、予実記録ができます。グループLINEだけに貼ってください。</p>
      <div className="linebox">{url}</div>
      <div className="row">
        <button type="button" className="btn" onClick={async () => ((await copyText(url)) ? say('コピーしました') : say('コピーできませんでした。アドレスを選んでコピーしてください', true))}><Icon n="copy" />コピーする</button>
        <a className="btn sub" href={url} target="_blank" rel="noopener">従業員の画面を見る</a>
        <button type="button" className="btn quiet" onClick={() => setAsk(true)}>新しいアドレスにする</button>
      </div>
      {ask && <Modal title="新しいアドレスにしますか？" onClose={() => setAsk(false)}>
        <p>今までのアドレスでは、すぐに見られなくなります。退職された方がいるときなどに使ってください。新しいアドレスは、グループLINEに貼り直してください。</p>
        <button type="button" className="btn big" disabled={busy} onClick={() => void run(async () => { await call('/api/admin/settings', { action: 'reissue' }); await s.reload(); setAsk(false); }, '新しいアドレスになりました')}>新しくする</button>
      </Modal>}
    </section>
  );
}

/** 自宅は、このリンクを開いた本人の端末にだけ送る */
function OwnLinks() {
  const s = useStore();
  const say = useSay();
  const [busy, run] = useBusy();
  const [shown, setShown] = useState<{ name: string; url: string } | null>(null);
  const [who, setWho] = useState('');
  const list = s.staff.filter((x) => !x.endDate || x.endDate >= s.today);
  const get = (renew: boolean) => run(async () => {
    const x = list.find((y) => y.id === who)!;
    const { path } = await call<{ path: string }>('/api/admin/homekey', { staffId: x.id, renew });
    const url = location.origin + path;
    setShown({ name: x.short, url });
    say((await copyText(url)) ? `${x.short}さんのリンクをコピーしました。ご本人にだけ送ってください` : '下のリンクを選んでコピーしてください');
  });
  return (
    <section className="card col">
      <h2>本人用リンク（予実記録の地図に、自分の自宅を出す）</h2>
      <p>自宅の印は、このリンクを一度開いた端末にだけ出ます。グループではなく、<strong>ご本人だけにLINEで送ってください</strong>。開かなくても、シフトの閲覧と予実記録は今までどおり使えます。</p>
      <div className="row">
        <select aria-label="だれのリンクか" value={who} style={{ width: 260 }} onChange={(e) => { setWho(e.target.value); setShown(null); }}><option value="">職員を選んでください</option>{list.map((x) => <option key={x.id} value={x.id}>{x.short}さん{x.homeLat === null ? '（自宅の住所がまだ）' : ''}</option>)}</select>
        <button type="button" className="btn" disabled={!who || busy} onClick={() => void get(false)}><Icon n="copy" />リンクをコピーする</button>
        <button type="button" className="btn quiet" disabled={!who || busy} onClick={() => void get(true)}>前のリンクを止めて作り直す</button>
      </div>
      {shown && <div className="linebox">{shown.name}さん用{'\n'}{shown.url}</div>}
    </section>
  );
}

function Import() {
  const [open, setOpen] = useState(() => location.hash === '#import');
  return (
    <section className="card col" id="import">
      <h2>今の行程表Excelを読み込む</h2>
      <p>最初の「先月分」や、Excelで作った週をアプリに入れます。読み込む前に、使う情報を画面で確かめられます。</p>
      <div><button type="button" className="btn sub" onClick={() => setOpen(true)}><Icon n="table" />読み込みを始める</button></div>
      {open && <ImportKoutei onClose={() => setOpen(false)} />}
    </section>
  );
}

function Station() {
  const s = useStore();
  const say = useSay();
  const [busy, run] = useBusy();
  const [v, setV] = useState<Settings>(s.settings);
  const set = (p: Partial<Settings>) => setV({ ...v, ...p });
  return (
    <section className="card col"><h2>ステーションと目安の数</h2>
      <div className="grid2">
        <label className="f">名前<input type="text" value={v.stationName} onChange={(e) => set({ stationName: e.target.value })} /></label>
        <label className="f">件数が多いと知らせる数（1人1日）<span className="unit"><input type="number" min={1} max={30} value={v.busyCount} onChange={(e) => set({ busyCount: Number(e.target.value) })} /><span>件</span></span></label>
        <label className="f">個人車の1kmあたりの金額<span className="unit"><input type="number" min={0} value={v.yenPerKm} onChange={(e) => set({ yenPerKm: Number(e.target.value) })} /><span>円</span></span></label>
      </div>
      <label className="f">住所（地図の起点になります）<span className="row" style={{ flexWrap: 'nowrap' }}><input type="text" value={v.stationAddress} onChange={(e) => set({ stationAddress: e.target.value, stationLat: null, stationLng: null })} />
        <button type="button" className="btn sub" disabled={busy || !v.stationAddress.trim()} onClick={() => void run(async () => { const { found } = await call<{ found: { lat: number; lng: number; title: string } | null }>(`/api/admin/geocode?q=${encodeURIComponent(v.stationAddress)}`); if (!found) return say('この住所は地図で見つかりませんでした', true); set({ stationLat: found.lat, stationLng: found.lng }); say(`「${found.title}」で見つかりました`); })}>地図で探す</button></span></label>
      {v.stationAddress && v.stationLat === null && <p className="mut">「地図で探す」を押すと、地図に花の印が出ます。</p>}
      <div><button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await call('/api/admin/settings', { action: 'save', settings: v }); await s.reload(); }, '保存しました')}>保存する</button></div>
    </section>
  );
}

function Backups() {
  const s = useStore();
  const [busy, run] = useBusy();
  const [list, setList] = useState<Backup[]>([]);
  const [target, setTarget] = useState<{ file?: File; id?: number; label: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => call<{ backups: Backup[] }>('/api/admin/backup').then((r) => setList(r.backups), () => {}), []);
  useEffect(() => void load(), [load]);
  const restore = () => run(async () => {
    await s.flush();
    let body: ArrayBuffer | undefined;
    if (target!.file) {
      body = await target!.file.arrayBuffer();
      const h = new Uint8Array(body, 0, 2);
      // 大きなファイルでも送れるよう、縮めて送る
      if (h[0] !== 0x1f) body = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    }
    const res = await fetch(`/api/admin/backup${target!.id ? `?id=${target!.id}` : ''}`, { method: 'POST', body });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'ファイルを読み込めませんでした。大きすぎるのかもしれません');
    setTarget(null);
    s.setMonth(monthOf(s.today));
    await load();
  }, '控えの内容に戻しました');
  return (
    <section className="card col"><h2>控え</h2>
      <p>毎日、その日の最初の変更の前に自動で控えをとります。大切な節目には、パソコンにも保存しておくと安心です。</p>
      <div className="row"><a className="btn" href="/api/admin/backup?now=1"><Icon n="out" />今の控えを保存する</a><button type="button" className="btn sub" onClick={() => file.current?.click()}>控えのファイルから戻す</button><input ref={file} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setTarget({ file: f, label: f.name }); e.target.value = ''; }} /></div>
      {list.length > 0 && <details><summary style={{ cursor: 'pointer', fontWeight: 700, minHeight: 36 }}>自動の控え　{list.length}件</summary>{list.map((b) => <div key={b.id} className="row" style={{ borderTop: '1px solid var(--line)' }}><span className="grow">{stampJst(b.at)} <span className="mut">{b.note || '毎日の控え'}</span></span><a className="btn quiet" href={`/api/admin/backup?id=${b.id}`}>保存</a><button type="button" className="btn quiet" onClick={() => setTarget({ id: b.id, label: `${stampJst(b.at)}の控え` })}>戻す</button></div>)}</details>}
      {target && <Modal title="控えから戻しますか？" onClose={() => setTarget(null)}>
        <p><strong>{target.label}</strong></p><p>名簿、シフト、予実記録が、すべて控えの内容に置き換わります。今の内容は、戻す前に自動で控えをとります。管理者の一覧と閲覧用アドレスは変わりません。</p>
        <button type="button" className="btn big" disabled={busy} onClick={() => void restore()}>{busy ? '戻しています…' : 'この控えに戻す'}</button>
      </Modal>}
    </section>
  );
}

function Admins({ info, reload }: { info: Info; reload: () => Promise<boolean> }) {
  const { admin } = useStore();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState<'add' | 'pass' | null>(null);
  const [v, setV] = useState({ name: '', login: '', password: '' });
  const send = (body: object, ok: string) => run(async () => { await call('/api/admin/settings', body); setOpen(null); setV({ name: '', login: '', password: '' }); await reload(); }, ok);
  return (
    <section className="card col"><h2>管理者</h2>
      {info.admins.map((a) => <div key={a.id} className="row"><strong>{a.name}</strong><span className="mut grow">{a.login}{a.id === admin.id && '（あなた）'}</span>{a.id !== admin.id && <button type="button" className="btn quiet" disabled={busy} onClick={() => { if (window.confirm(`${a.name}さんを管理者から外しますか？`)) void send({ action: 'removeAdmin', id: a.id }, '管理者から外しました'); }}>外す</button>}</div>)}
      <div className="row"><button type="button" className="btn sub" onClick={() => setOpen('add')}><Icon n="plus" size={18} />管理者を追加</button><button type="button" className="btn quiet" onClick={() => setOpen('pass')}>自分のパスワードを変える</button></div>
      {open && <Modal title={open === 'add' ? '管理者を追加' : 'パスワードを変える'} onClose={() => setOpen(null)}>
        <form className="col" onSubmit={(e) => { e.preventDefault(); void send({ action: open === 'add' ? 'addAdmin' : 'password', ...v }, open === 'add' ? '追加しました' : 'パスワードを変えました'); }}>
          {open === 'add' && <><label className="f">お名前<input type="text" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label><label className="f">ログインID<input type="text" autoCapitalize="none" required value={v.login} onChange={(e) => setV({ ...v, login: e.target.value })} /></label></>}
          <label className="f">パスワード（8文字以上）<input type="password" autoComplete="new-password" minLength={8} required value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></label>
          <button className="btn big" disabled={busy}>保存する</button>
        </form>
      </Modal>}
    </section>
  );
}
