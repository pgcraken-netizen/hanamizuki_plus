'use client';
import { useMemo, useRef, useState } from 'react';
import { Icon, Modal, Seg, call, errText, useBusy } from '@/components/ui';
import { JOBS, jobOf, jobsText, licenseOfJob } from '@/lib/defaults';
import { newId } from '@/lib/names';
import { buildRoster, rulesText, type Row } from '@/lib/rosterBuild';
import type { RosterFile } from '@/lib/rosterRead';
import { WD, hm, weekday } from '@/lib/time';
import type { Client, Staff, Vehicle, VisitRule } from '@/lib/types';
import { CarForm, ClientForm, StaffForm } from './PeopleForms';
import { useStore } from './store';

type Tab = 'staff' | 'clients' | 'vehicles';
type Any = Row<Staff> | Row<Client> | Row<Vehicle>;
interface Choice { pick?: boolean; over?: boolean; edit?: Staff | Client | Vehicle }
const WHO: Record<Tab, string> = { staff: '職員', clients: '利用者様', vehicles: '車' };
const STATE = { new: ['done', '新しく足す'], fill: ['info', '空きを埋める'], diff: ['warn', '違うところあり'], same: ['gray', '登録ずみ'] } as const;
const FILES: [string, string, string][] = [
  ['職員の名簿', '「名前・職種（資格）・勤務形態・勤務曜日・移動手段」の表', 'お名前、職種、働き方、曜日、時間、移動手段'],
  ['利用者様の名簿・相性表', '「利用者名・郵便番号・住所・訪問曜日・時間・訪問資格」と、職員のお名前の列', 'お名前、住所、訪問する職種、曜日と時間、職員ごとの相性の○×'],
  ['行程表', '例：行程表.xlsx、行程表自動回復済み.xlsx', '職員の並び、利用者様のお名前、いつもの曜日と時間'],
  ['出勤簿', '例：R8出勤簿常勤….xlsx', '職員のお名前、常勤・非常勤'],
  ['車の使用届', '例：個人車両使用届….xlsx、社有車貸与使用届….xlsx', '職員のお名前、社有車の番号と使う人'],
];

/** 過去の Excel から名簿をまとめて登録する。選ぶ → 確かめる → 入れる */
export function ImportRoster({ start = 'staff', onClose, onNext }: { start?: Tab; onClose: () => void; onNext?: () => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const input = useRef<HTMLInputElement>(null);
  const ids = useRef(new Map<string, string>());
  const [files, setFiles] = useState<RosterFile[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>(start);
  const [kinds, setKinds] = useState<Record<string, 'staff' | 'clients'>>({});
  const [link, setLink] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [edit, setEdit] = useState<{ tab: Tab; key: string; value: Staff | Client | Vehicle } | null>(null);
  const [done, setDone] = useState<Record<Tab, number> | null>(null);

  const read = (list: File[]) => run(async () => {
    const { readRosterFile } = await import('@/lib/rosterRead');
    const ok: RosterFile[] = [];
    const bad: string[] = [];
    for (const f of list) {
      try {
        ok.push(await readRosterFile(f.name, await f.arrayBuffer(), s.today));
      } catch (e) {
        bad.push(`${f.name}：${errText(e)}`);
      }
    }
    const next = [...files.filter((f) => !ok.some((x) => x.name === f.name)), ...ok];
    setFiles(next);
    setErrors(bad);
    if (ok.length && !files.length) {
      const r = build(next, {}, {});
      if (!r[tab].length) setTab(r.staff.length ? 'staff' : r.clients.length ? 'clients' : 'vehicles');
    }
  });
  const visits = useMemo(() => {
    const out: Record<string, VisitRule[]> = {};
    for (const d of Object.values(s.ctx.docs)) for (const v of d.visits) if (v.clientId && v.kind === 'visit') (out[v.clientId] ??= []).push({ weekday: weekday(v.date), start: hm(v.start), minutes: v.end - v.start, license: 'any', frequency: 'weekly', people: 1, note: '' });
    return out;
  }, [s.ctx.docs]);
  const build = (list: RosterFile[], k: typeof kinds, l: typeof link) => buildRoster({
    sources: list.flatMap((f) => f.sources.map((x) => (x.type === 'table' ? { ...x, kind: k[`${x.file}/${x.sheet}`] ?? x.kind } : x))),
    staff: s.staff, clients: s.clients, vehicles: s.vehicles, today: s.today, link: l, visits,
    idOf: (key) => ids.current.get(key) ?? ids.current.set(key, newId(key[0] === 'v' ? 'car' : key[0])).get(key)!,
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const roster = useMemo(() => build(files, kinds, link), [files, kinds, link, s.staff, s.clients, s.vehicles]);

  const of = (t: Tab, r: Any) => choice[`${t}:${r.key}`] ?? {};
  const set = (t: Tab, key: string, p: Choice) => setChoice((o) => ({ ...o, [`${t}:${key}`]: { ...o[`${t}:${key}`], ...p } }));
  const valueOf = (t: Tab, r: Any) => of(t, r).edit ?? (of(t, r).over ? r.over : r.value);
  /** 変わるものがある行だけを入れる */
  const useful = (t: Tab, r: Any) => r.state === 'new' || r.fills.length > 0 || !!of(t, r).over || !!of(t, r).edit;
  const chosen = (t: Tab, r: Any) => useful(t, r) && (of(t, r).pick ?? (r.pick || !!of(t, r).over || !!of(t, r).edit));
  const rows: Record<Tab, Any[]> = { staff: roster.staff, clients: roster.clients, vehicles: roster.vehicles };
  const sum = (t: Tab) => rows[t].filter((r) => chosen(t, r)).length;
  const total = sum('staff') + sum('clients') + sum('vehicles');

  const send = () => run(async () => {
    await s.flush();
    const pick = <T,>(t: Tab) => rows[t].filter((r) => chosen(t, r)).map((r) => valueOf(t, r) as T);
    const staff = pick<Staff>('staff');
    const clients = pick<Client>('clients');
    const vehicles = pick<Vehicle>('vehicles');
    const people = new Set([...s.staff, ...staff].map((x) => x.id));
    const cars = new Set([...s.vehicles, ...vehicles].map((x) => x.id));
    // 入れないことにした人や車への結び付きは外す
    await call('/api/admin/roster', {
      staff: staff.map((x) => (cars.has(x.vehicleId) ? x : { ...x, vehicleId: '' })),
      vehicles: vehicles.map((x) => (people.has(x.staffId) ? x : { ...x, staffId: '' })),
      clients: clients.map((x) => (x.given ? { ...x, given: { ...x.given, at: new Date().toISOString(), ok: Object.fromEntries(Object.entries(x.given.ok).filter(([id]) => people.has(id))) } } : x)),
    });
    await s.reload();
    setDone({ staff: staff.length, clients: clients.length, vehicles: vehicles.length });
  });
  const people = [...s.staff, ...roster.staff.map((x) => x.value).filter((x) => !s.staff.some((y) => y.id === x.id))];
  const list = rows[tab];
  const usable = list.filter((r) => useful(tab, r));
  const allOn = usable.length > 0 && usable.every((r) => chosen(tab, r));
  const missing = tab === 'vehicles' ? [] : roster.missing[tab];
  return (
    <Modal wide title={done ? '名簿に入れました' : files.length ? '入れる前に確かめてください' : '過去のExcelから名簿をつくる'} onClose={onClose}>
      <input ref={input} type="file" accept=".xlsx" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; if (f.length) void read(f); e.target.value = ''; }} />
      {errors.length > 0 && !done && <div className="notice bad" role="alert"><Icon n="x" /><p>{errors.map((e) => <span key={e} style={{ display: 'block', overflowWrap: 'anywhere' }}>{e}</span>)}</p></div>}
      {done ? <>
        <div className="row"><img src="/flower.png" alt="" width={48} /><p className="grow">{(['staff', 'clients', 'vehicles'] as Tab[]).filter((t) => done[t]).map((t) => `${WHO[t]} ${done[t]}${t === 'vehicles' ? '台' : '名'}`).join('、')}を登録しました。</p></div>
        <p className="mut">続けて、同じ行程表のExcelから、訪問の予定も読み込めます。住所を入れた方は、「訪問マップ」の「住所から探す」で地図に出せます。</p>
        <div className="row">{onNext && <button type="button" className="btn big" onClick={onNext}>続けて訪問の予定を読み込む</button>}<button type="button" className={onNext ? 'btn quiet' : 'btn big'} onClick={onClose}>閉じる</button></div>
      </> : !files.length ? <>
        <p>お手元のExcelを選ぶと、名簿に使える情報だけを自動で読み取ります。<strong>まとめて何枚でも選べます。</strong></p>
        <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>読めるExcel</th><th>目じるし</th><th>使う情報</th></tr></thead><tbody>{FILES.map(([a, b, c]) => <tr key={a}><td><strong>{a}</strong></td><td className="small">{b}</td><td className="small">{c}</td></tr>)}</tbody></table></div>
        <p className="mut">全部そろっていなくても大丈夫です。行程表だけでも、職員と利用者様のお名前、いつもの曜日と時間が入ります。電話番号や生年月日などは読みません。</p>
        <button type="button" className="btn big" disabled={busy} onClick={() => input.current?.click()}>{busy ? '読んでいます…' : 'Excelを選ぶ（何枚でも）'}</button>
        <p className="mut">選んでも、まだ保存はされません。次の画面で中身を確かめてから入れます。</p>
      </> : <>
        <details open={files.some((f) => f.sources.some((x) => x.type === 'table' && !x.sure))}><summary className="sum">読んだExcel　{files.length}枚</summary>
          <ul className="srcs">{files.map((f) => (
            <li key={f.name}><strong style={{ overflowWrap: 'anywhere' }}>{f.name}</strong><button type="button" className="btn quiet" aria-label={`${f.name}を使わない`} onClick={() => setFiles(files.filter((x) => x !== f))}>外す</button>
              {f.sources.map((x, i) => <div key={i} className="small">{x.type === 'weeks' ? `行程表 ${x.weeks.length}週分。近い8週から、いつもの訪問を読みます` : x.type === 'form' ? `${x.label}：${[x.number, x.plate, x.staff.name].filter(Boolean).join(' ')}` : <>
                シート「{x.sheet}」は <select aria-label={`${x.sheet}の種類`} value={kinds[`${x.file}/${x.sheet}`] ?? x.kind} onChange={(e) => setKinds({ ...kinds, [`${x.file}/${x.sheet}`]: e.target.value as 'staff' | 'clients' })}><option value="staff">職員の名簿</option><option value="clients">利用者様の名簿</option></select>{!x.sure && <span className="pill warn">どちらか確かめてください</span>}
                <br />使う列：{x.used.join('、')}{x.unused.length > 0 && <span className="mut">　使わない列：{x.unused.join('、')}</span>}</>}</div>)}
            </li>))}</ul></details>
        <div className="row"><Seg label="名簿の種類" value={tab} onChange={setTab} options={(['staff', 'clients', 'vehicles'] as Tab[]).map((t) => [t, `${WHO[t]} ${rows[t].length}`])} /><div className="grow" />
          <button type="button" className="btn sub" disabled={busy} onClick={() => input.current?.click()}><Icon n="plus" size={18} w={2.4} />{busy ? '読んでいます…' : 'Excelを足す'}</button></div>
        {usable.length > 0 && <label className="check"><input type="checkbox" checked={allOn} onChange={(e) => usable.forEach((r) => set(tab, r.key, { pick: e.target.checked }))} />{WHO[tab]}をすべて選ぶ（{sum(tab)} / {usable.length}）</label>}
        <ul className="people roster">{list.map((r) => {
          const v = valueOf(tab, r);
          const c = of(tab, r);
          const name = tab === 'vehicles' ? `${(v as Vehicle).number} ${(v as Vehicle).plate}` : (v as Staff).name;
          const [cls, label] = STATE[r.state === 'diff' && c.over ? 'fill' : r.state];
          return (
            <li key={r.key} className={useful(tab, r) && !chosen(tab, r) ? 'off' : ''}>
              <input type="checkbox" aria-label={`${name}を入れる`} disabled={!useful(tab, r)} checked={chosen(tab, r)} onChange={(e) => set(tab, r.key, { pick: e.target.checked })} />
              <span className="grow">
                <strong>{name}</strong>{tab === 'clients' && '様'} <span className={`pill ${cls}`}>{c.over ? 'Excelの内容にする' : label}</span>
                <br /><span className="small">{tab === 'staff' ? staffText(v as Staff) : tab === 'clients' ? clientText(v as Client, people) : carText(v as Vehicle, people)}</span>
                {r.state !== 'new' && r.fills.length > 0 && <><br /><span className="small">埋めるところ：{r.fills.join('、')}</span></>}
                {r.diffs.length > 0 && <span className="diffs">{r.diffs.map(([f, a, b]) => <span key={f}>{f}：今 {a || 'なし'}　→　Excel <strong>{b}</strong></span>)}<Seg label={`${name}の違うところ`} value={c.over ? 'x' : 'n'} onChange={(k) => set(tab, r.key, { over: k === 'x', pick: undefined, edit: undefined })} options={[['n', '今のまま'], ['x', 'Excelの内容にする']]} /></span>}
                {r.twin && <span className="warnline">行程表の「{r.twin.name}」と同じ方とみて、1人にまとめました。<button type="button" className="btn quiet slim" onClick={() => setLink({ ...link, [`w:${r.twin!.key}`]: '' })}>別の方です</button></span>}
                {r.warns.map((w) => <span key={w} className="warnline">{w}</span>)}
                {(r.similar.length > 0 || link[`${tab[0]}:${r.key}`] !== undefined) && <label className="warnline">{r.assumed ? '訪問の曜日と時刻が同じなので、同じ方とみています。' : '似たお名前が名簿にあります。'}<select aria-label={`${name}と同じ方`} value={link[`${tab[0]}:${r.key}`] ?? r.assumed ?? ''} onChange={(e) => { setLink({ ...link, [`${tab[0]}:${r.key}`]: e.target.value }); set(tab, r.key, { pick: undefined, over: false, edit: undefined }); }}><option value="">別の方（新しく足す）</option>{(tab === 'staff' ? s.staff : s.clients).filter((x) => r.similar.some((y) => y.id === x.id) || link[`${tab[0]}:${r.key}`] === x.id || r.assumed === x.id).map((x) => <option key={x.id} value={x.id}>{x.name}と同じ方</option>)}</select></label>}
              </span>
              {tab === 'staff' && r.state === 'new' && <select aria-label={`${name}の職種`} value={jobOf(v as Staff)} onChange={(e) => set(tab, r.key, { edit: { ...(v as Staff), job: e.target.value, license: licenseOfJob(e.target.value) } })}>{[...new Set([jobOf(v as Staff), ...JOBS])].map((x) => <option key={x}>{x}</option>)}</select>}
              <button type="button" className="btn sub slim" aria-label={`${name}を直す`} onClick={() => setEdit({ tab, key: r.key, value: v })}>直す</button>
            </li>);
        })}</ul>
        {!list.length && <p className="mut">読んだExcelの中に、{WHO[tab]}の情報はありませんでした。</p>}
        {missing.length > 0 && <div className="notice"><Icon n="people" /><p><strong>今の名簿にいて、Excelの名簿にいない方：</strong>{missing.join('、')}<br /><span className="mut">自動では外しません。{tab === 'staff' ? '退職' : 'ご利用の終了'}のときは、毎月の作業の{tab === 'staff' ? '①' : '②'}で「変える」を押してください。</span></p></div>}
        <div className="stick">
          <p className="mut">選んだ方だけを入れます。今の名簿にある内容は、「Excelの内容にする」を選ばないかぎり変わりません。</p>
          <button type="button" className="btn big" disabled={busy || !total} onClick={() => void send()}>{busy ? '入れています…' : total ? `職員${sum('staff')}名・利用者様${sum('clients')}名・車${sum('vehicles')}台を名簿に入れる` : '入れるものがありません'}</button>
        </div>
      </>}
      {edit?.tab === 'staff' && <StaffForm value={edit.value as Staff} busy={false} onClose={() => setEdit(null)} onSave={(v) => { set('staff', edit.key, { edit: v, pick: true }); setEdit(null); }} />}
      {edit?.tab === 'clients' && <ClientForm value={edit.value as Client} busy={false} onClose={() => setEdit(null)} onSave={(v) => { set('clients', edit.key, { edit: v, pick: true }); setEdit(null); }} />}
      {edit?.tab === 'vehicles' && <CarForm value={edit.value as Vehicle} busy={false} onClose={() => setEdit(null)} onSave={(v) => { set('vehicles', edit.key, { edit: v, pick: true }); setEdit(null); }} />}
    </Modal>
  );
}

const staffText = (x: Staff) => `表の名前「${x.short}」　${jobOf(x)}・${x.employment}　${x.workdays.map((d) => WD[d]).join('')}　${x.workFrom}〜${x.workTo}${x.homeAddress ? `　${x.homeAddress}` : ''}`;
const clientText = (x: Client, staff: Staff[]) => {
  const names = (k: 'ok' | 'ng') => staff.filter((p) => x.given?.ok[p.id] === k).map((p) => p.short).join('・') || 'なし';
  return <>{x.address || '住所はまだ'}<br />{[jobsText(x) && `職種：${jobsText(x)}`, rulesText(x.rules) || '訪問の条件はまだ', x.note].filter(Boolean).join('　')}{x.given && <><br />相性　<strong>○</strong> {names('ok')}　<strong>×</strong> {names('ng')}</>}</>;
};
const carText = (x: Vehicle, staff: Staff[]) => `おもに使う人：${staff.find((p) => p.id === x.staffId)?.short ?? '決めない'}`;
