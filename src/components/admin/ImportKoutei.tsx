'use client';
import { useMemo, useRef, useState } from 'react';
import { Icon, Modal, call, useBusy } from '@/components/ui';
import { buildNames } from '@/lib/engine';
import type { ImportFile, ImportWeek } from '@/lib/importer';
import { applyWeeks } from '@/lib/importApply';
import { nameKey, surname } from '@/lib/names';
import { addDays, jpDate, md, monthOf, weekDates } from '@/lib/time';
import { Koutei } from './Koutei';
import { useStore } from './store';

interface Result { visits: number; newClients: string[]; unknownStaff: string[] }

const USE: [string, string][] = [
  ['職員のお名前', '左の列。名簿の職員と結びつけます'], ['日付と時間', 'シート名と日にち、マスの位置から読みます'], ['利用者様のお名前', 'マスの文字。名簿と結びつけます'],
  ['お休み・時間外', '青い帯'], ['2人での訪問・付き添い', '★の印、水色のマス'], ['変わった所と更新回数', '赤字、左上の①②と日付'], ['会議・書記・研修など', '訪問ではない予定として入れます'],
];
const SKIP = ['右の件数・合計（アプリが数え直します）', '表の外のメモ', '図形や写真', '住所・相性（「名簿」と③で入れます）'];

/** 今の行程表 Excel を選ぶ → 使う情報を見る → 入れる */
export function ImportKoutei({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [busy, run] = useBusy();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<(ImportFile & { name: string }) | null>(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState<number[]>([]);
  const [show, setShow] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  const read = (f: File) => run(async () => {
    setError('');
    setFile(null);
    try {
      const { readKouteihyo } = await import('@/lib/importer');
      const r = await readKouteihyo(await f.arrayBuffer(), s.today);
      // 同じ週のシートが重なるときは、あとのシートを選んでおく
      const last = new Map(r.weeks.map((x, i) => [x.monday, i]));
      const first = r.weeks.map((_, i) => i).filter((i) => r.weeks[i].monday >= addDays(s.today, -42) && last.get(r.weeks[i].monday) === i);
      setFile({ ...r, name: f.name });
      setPick(first);
      setShow(first[first.length - 1] ?? r.weeks.length - 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'このファイルは読めませんでした');
    }
  });
  const send = () => run(async () => {
    await s.flush();
    const r = await call<Result>('/api/admin/import', { weeks: pick.map((i) => file!.weeks[i]) });
    await s.reload();
    setFile(null);
    setResult(r);
  });
  return (
    <Modal wide title={result ? '読み込みました' : file ? '読み込む内容を確かめてください' : '行程表Excelを読み込む'} onClose={onClose}>
      <input ref={input} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
      {result ? <>
        <div className="row"><img src="/flower.png" alt="" width={48} /><p className="grow">訪問 <strong>{result.visits}件</strong>が入りました。</p></div>
        {result.newClients.length > 0 && <p>名簿に足した利用者様：{result.newClients.join('、')}<br /><span className="mut">住所と訪問の条件は、「名簿」で入れてください。</span></p>}
        {result.unknownStaff.length > 0 && <p className="err">名簿にいないので入れていない職員：{result.unknownStaff.join('、')}</p>}
        <button type="button" className="btn big" onClick={onClose}>閉じる</button>
      </> : file ? <Preview file={file} pick={pick} setPick={setPick} show={show} setShow={setShow} busy={busy} onSend={() => void send()} onBack={() => input.current?.click()} /> : <>
        {error && <div className="notice bad" role="alert"><Icon n="x" /><p>{error}</p></div>}
        <Guide />
        <button type="button" className="btn big" disabled={busy || !s.staff.length} onClick={() => input.current?.click()}>{busy ? '読んでいます…' : 'Excelを選ぶ'}</button>
        <p className="mut">{s.staff.length ? '選んでも、まだ保存はされません。次の画面で中身を確かめてから入れます。' : '先に「名簿」へ職員を登録してください。お名前をもとに結びつけます。'}</p>
      </>}
    </Modal>
  );
}

function Guide() {
  return (
    <div className="duo even">
      <section className="col tight">
        <h3><span className="pill done">読み込むファイル</span>　行程表のExcel</h3>
        <ul className="plain">
          <li>ファイル名に<strong>「行程表」</strong>が入っているもの<br /><span className="mut">例：行程表.xlsx、行程表自動回復済み.xlsx</span></li>
          <li>下のシートの名前が<strong>「12月7日 ～」</strong>のように週の始まりの日付</li>
          <li>7行目に<strong>「9時」「10時」…</strong>と時刻が並んでいる</li>
          <li>ファイルの種類は<strong>.xlsx</strong></li>
        </ul>
        <div className="mock" aria-hidden>
          <div className="t">行程表　　2026年12月7日～12月12日</div>
          <div className="r h"><span /><span /><span>9時</span><span>10時</span><span>11時</span><span>12時</span></div>
          <div className="r"><span>7 月</span><span>職員名</span><b>利用者様</b><span /><b>利用者様</b><i /></div>
          <div className="r"><span /><span>職員名</span><span /><b>利用者様★</b><span /><i /></div>
          <div className="tabs2"><span>11月30日 ～</span><span className="on">12月7日 ～</span><span>12月14日 ～</span></div>
        </div>
      </section>
      <section className="col tight">
        <h3><span className="pill gray">ここでは読まないファイル</span></h3>
        <ul className="plain">
          <li>「R8出勤簿常勤…」などの<strong>出勤簿</strong></li>
          <li>「個人車両使用届…」「社有車貸与使用届…」などの<strong>使用届</strong><br /><span className="mut">日々の予実記録から、アプリが作ります。</span></li>
          <li><strong>勤務表</strong><br /><span className="mut">お休みは、行程表の青い帯から分かります。</span></li>
          <li>「hanamizuki-…json.gz」などの<strong>控えのファイル</strong><br /><span className="mut">「設定」の「控えのファイルから戻す」で読みます。</span></li>
        </ul>
        <p className="mut">まちがえて選んでも大丈夫です。何のファイルかをお知らせして、何も変えません。</p>
      </section>
    </div>
  );
}

function Preview({ file, pick, setPick, show, setShow, busy, onSend, onBack }: { file: ImportFile & { name: string }; pick: number[]; setPick: (p: number[]) => void; show: number; setShow: (i: number) => void; busy: boolean; onSend: () => void; onBack: () => void }) {
  const s = useStore();
  const { weeks, skipped } = file;
  const week = weeks[show];
  // サーバーと同じ処理を画面の中だけで行い、入れたあとの表を先に見せる
  const one = useMemo(() => {
    const r = applyWeeks([week], s.staff, s.clients, {});
    return { ...r, names: buildNames(s.staff, [...s.clients, ...r.newClients]) };
  }, [week, s.staff, s.clients]);
  const all = useMemo(() => applyWeeks(pick.map((i) => weeks[i]), s.staff, s.clients, {}), [pick, weeks, s.staff, s.clients]);
  const similar = useMemo(() => Object.fromEntries(all.newClients.map((c) => [c.id, s.clients.filter((x) => nameKey(surname(x.name)) === nameKey(surname(c.name)) || nameKey(x.name).startsWith(nameKey(c.name)) || nameKey(c.name).startsWith(nameKey(x.name))).slice(0, 3)])), [all, s.clients]);
  const count = (w: ImportWeek, f: (x: ImportWeek['items'][number]) => boolean) => w.items.filter(f).length;
  const visits = count(week, (x) => x.kind === 'visit');
  const facts: [string, string][] = [
    ['訪問', `${visits}件`], ['職員', `${new Set(week.rows.map((r) => r.staff)).size}名`], ['利用者様', `${new Set(week.items.filter((x) => x.kind === 'visit').map((x) => nameKey(x.text))).size}名`],
    ['1日お休み', `のべ${week.rows.filter((r) => r.allOff).length}日`], ['★ 2人目', `${count(week, (x) => x.star)}件`], ['担当がまだ', `${count(week, (x) => x.lost)}件`],
    ['赤字', `${count(week, (x) => x.red)}件`], ['会議・書記など', `${count(week, (x) => !['visit', 'off'].includes(x.kind))}件`], ['更新', week.rev ? `${week.rev.n}回目（${md(week.rev.date)}）` : '印なし'],
  ];
  const dates = new Set(weekDates(week.monday));
  const old = [...new Set([...dates].map(monthOf))].flatMap((m) => s.ctx.docs[m]?.visits ?? []).filter((v) => dates.has(v.date) && v.kind === 'visit').length;
  // 読み込んでいない月は件数が分からないので、件数なしで伝える
  const hidden = [...new Set([...dates].map(monthOf))].some((m) => !s.ctx.docs[m] && s.allMonths.includes(m));
  const toggle = (i: number, on: boolean) => {
    setPick(on ? [...pick.filter((k) => weeks[k].monday !== weeks[i].monday), i] : pick.filter((k) => k !== i));
    if (on) setShow(i);
  };
  return (
    <>
      <div className="row"><span className="pill done"><Icon n="check" size={16} />行程表として読めました</span><strong className="grow" style={{ overflowWrap: 'anywhere' }}>{file.name}</strong><button type="button" className="btn quiet" onClick={onBack}>別のファイルを選ぶ</button></div>
      <div className="imp">
        <section className="col tight">
          <h3>1. 入れる週を選ぶ</h3>
          <ul className="weeks">{weeks.map((w, i) => [w, i] as const).reverse().map(([w, i]) => (
            <li key={i} className={show === i ? 'on' : ''}><input type="checkbox" aria-label={`${md(w.monday)}の週を入れる`} checked={pick.includes(i)} onChange={(e) => toggle(i, e.target.checked)} />
              <button type="button" aria-pressed={show === i} onClick={() => setShow(i)}><strong>{w.monday.slice(0, 4)}年 {md(w.monday)}の週</strong><small>シート「{w.sheet.trim()}」・訪問{count(w, (x) => x.kind === 'visit')}件</small></button></li>
          ))}</ul>
          {skipped.length > 0 && <details><summary className="mut" style={{ cursor: 'pointer', minHeight: 36 }}>使わないシート　{skipped.length}枚</summary><ul className="plain small">{skipped.map((x, i) => <li key={i}>「{x.sheet}」：{x.reason}</li>)}</ul></details>}
        </section>
        <section className="col tight" style={{ minWidth: 0 }}>
          <h3>2. 入れたあとの表を見る　<span className="mut">{jpDate(week.monday)}の週</span></h3>
          <ul className="factrow">{facts.map(([t, v]) => <li key={t}><small>{t}</small><b>{v}</b></li>)}</ul>
          {(old > 0 || hidden) && <p className="pill warn" style={{ whiteSpace: 'normal', alignSelf: 'flex-start' }}>アプリに今ある、この週の訪問{old > 0 && !hidden ? `${old}件` : ''}は、このExcelの内容に置きかわります。</p>}
          <div style={{ maxHeight: 420, overflow: 'auto' }}><Koutei docs={one.docs} names={one.names} monday={week.monday} minWidth={720} /></div>
          <details open><summary className="sum">Excelのどの情報を使うのか</summary>
            <ul className="uses">{USE.map(([a, b]) => <li key={a}><span className="pill done">使う</span><span><strong>{a}</strong><br /><small>{b}</small></span></li>)}{SKIP.map((a) => <li key={a}><span className="pill gray">使わない</span><span className="small">{a}</span></li>)}</ul></details>
        </section>
      </div>
      {(all.unknownStaff.length > 0 || all.newClients.length > 0) && <section className="col tight">
        <h3>3. 名簿と結びつかないお名前</h3>
        {all.unknownStaff.length > 0 && <div className="notice bad"><Icon n="x" /><p><strong>職員：{all.unknownStaff.join('、')}</strong><br />名簿にいないので、この方の予定は入りません。入れたいときは、先に「名簿」で追加するか、「別の書き方」にこの名前を足してください。</p></div>}
        {all.newClients.length > 0 && <details open={all.newClients.length <= 12}><summary className="sum">利用者様：{all.newClients.length}名を、新しい方として名簿に足します</summary>
          <ul className="plain">{all.newClients.map((c) => <li key={c.id}>{c.name}様{similar[c.id]?.length > 0 && <span className="mut">　似たお名前：{similar[c.id].map((x) => `${x.name}様`).join('、')}</span>}</li>)}</ul>
          <p className="mut">同じ方なら、先に「名簿」の「別の書き方」にこの名前を足してから、もう一度読み込んでください。</p></details>}
      </section>}
      <div className="stick">
      <p className="mut">選んだ週だけが置きかわります。読み込む前の内容は、自動で控えに残ります。</p>
      <button type="button" className="btn big" disabled={busy || !pick.length || pick.length > 30} onClick={onSend}>{busy ? '入れています…' : !pick.length ? '入れる週を選んでください' : pick.length > 30 ? '1回に30週までにしてください' : `${pick.length}週・訪問${all.visits}件を入れる`}</button>
      </div>
    </>
  );
}
