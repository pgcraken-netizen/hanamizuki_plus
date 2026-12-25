import { LIC, emptyClient, emptyStaff, emptyVehicle, jobOf, licenseOfJob } from './defaults';
import { DAY_END } from './engine';
import type { ImportWeek } from './importer';
import { nameKey, surname } from './names';
import type { ClientLine, Source, StaffLine } from './rosterRead';
import { WD, addDays, hm } from './time';
import type { Client, Compat, Staff, Vehicle, VisitRule } from './types';

/** 読み取った情報を人ごとにまとめ、今の名簿とくらべて「足す・補う・違う」に分ける */

export type RowState = 'new' | 'fill' | 'diff' | 'same';
export interface Row<T> {
  key: string;
  state: RowState;
  /** このまま入れたときの中身。今の名簿にある内容は変えず、空いている所だけを埋める */
  value: T;
  /** 違う所を Excel の内容にしたときの中身 */
  over: T;
  /** 今の名簿と違う所 [項目, 今, Excel] */
  diffs: [string, string, string][];
  fills: string[];
  from: string[];
  warns: string[];
  /** はじめから選んでおくか */
  pick: boolean;
  similar: { id: string; name: string }[];
  /** お名前が1文字違いで、訪問の曜日と時刻も同じなので、同じ方とみなした相手の id */
  assumed?: string;
  /** 行程表での別の書き方（1文字違い）。同じ方とみて1人にまとめたもの */
  twin?: { key: string; name: string };
}
export interface Roster { staff: Row<Staff>[]; clients: Row<Client>[]; vehicles: Row<Vehicle>[]; missing: { staff: string[]; clients: string[] } }

interface Person<L> { key: string; keys: string[]; line: L; guess: Partial<L>; from: string[]; warns: string[]; old: boolean; short?: string; twin?: { key: string; name: string } }

const FIELD: Record<string, string> = {
  job: '職種', jobs: '訪問する職種', employment: '働き方', workdays: '勤務の曜日', workFrom: '勤務の始まり', workTo: '勤務の終わり', transport: '移動手段', homeAddress: '自宅の住所', startDate: '始まる日', endDate: '終わる日',
  postal: '郵便番号', address: '住所', rules: '訪問の条件', note: 'メモ', given: '相性', color: '色', vehicleId: '使う車', plate: '車両No.', staffId: 'おもに使う人',
};
const FREQ = { weekly: '', biweekly: '（隔週）', monthly: '（月1回）', bimonthly: '（2か月に1回）' };
export const rulesText = (r: VisitRule[]) => r.map((x) => `${WD[x.weekday]}${x.start} ${x.minutes}分${x.license === 'any' ? '' : ` ${LIC[x.license]}`}${x.people > 1 ? ` ${x.people}名` : ''}${FREQ[x.frequency]}`).join('、');
const show = (k: string, v: unknown) => (k === 'workdays' ? (v as number[]).map((d) => WD[d]).join('') : k === 'rules' ? rulesText(v as VisitRule[]) : String(v));
const marks = (c: Compat) => Object.entries(c.ok).map((x) => x.join(':')).sort().join();
const blank = (v: unknown) => v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length);
const mode = (list: number[]) => [...new Set(list)].sort((a, b) => list.filter((x) => x === b).length - list.filter((x) => x === a).length || a - b)[0];
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

/** 同じ週のシートは最後のものを使い、近い8週だけを見る */
export function recentWeeks(weeks: ImportWeek[], today: string): ImportWeek[] {
  const by = new Map(weeks.filter((w) => w.monday <= addDays(today, 35)).map((w) => [w.monday, w]));
  return [...by.values()].sort((a, b) => a.monday.localeCompare(b.monday)).slice(-8);
}

/** 近い週の訪問のくり返しから、いつもの曜日・時刻・回数を読み取る */
export function rulesFromWeeks(key: string, weeks: ImportWeek[], license: (staff: string) => Staff['license'] | undefined): VisitRule[] {
  const seen = new Map<number, { week: number; start: number; minutes: number; star: boolean; lic?: string }[]>();
  weeks.forEach((w, week) => w.items.forEach((x) => {
    if (x.kind === 'visit' && nameKey(x.text) === key) seen.set(x.day + 1, [...(seen.get(x.day + 1) ?? []), { week, start: x.start, minutes: x.end - x.start, star: x.star, lic: license(x.staff) }]);
  }));
  return [...seen].sort(([a], [b]) => a - b).flatMap(([weekday, list]) => {
    const at = [...new Set(list.map((x) => x.week))].sort((a, b) => a - b);
    // 1回だけの曜日は、振替かもしれないので条件にしない
    if (at.length < 2) return [];
    const gap = median(at.slice(1).map((w, i) => w - at[i]));
    const lic = new Set(list.map((x) => x.lic));
    const lead = list.filter((x) => !x.star);
    const base = lead.length ? lead : list;
    const start = mode(base.map((x) => x.start));
    return [{
      weekday, start: hm(start), minutes: mode(base.filter((x) => x.start === start).map((x) => x.minutes)), license: lic.size === 1 && !lic.has(undefined) ? (list[0].lic as Staff['license']) : 'any',
      frequency: gap <= 1 ? 'weekly' : gap === 2 ? 'biweekly' : 'monthly', people: at.filter((w) => list.some((x) => x.week === w && x.star)).length * 2 > at.length ? 2 : 1, note: '',
    } satisfies VisitRule];
  });
}

function find<L>(people: Person<L>[], name: string, partial: boolean): Person<L> | undefined {
  const k = nameKey(name);
  const hit = people.find((p) => p.keys.includes(k));
  if (hit || !partial) return hit;
  // 「山田」と「山田　花子」は、1人にしぼれるときだけ同じ人とみなす
  const near = people.filter((p) => p.keys.some((x) => (x.length > k.length ? x.startsWith(k) && k.length > 1 : k.startsWith(x) && x.length > 1)));
  return near.length === 1 ? near[0] : undefined;
}

const near1 = (a: string, b: string) => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  return a.length === b.length && Array.from(a).filter((c, i) => c !== Array.from(b)[i]).length === 1;
};

/** 1文字違いで、名字が同じで、同じ曜日・時刻に訪問がある方は、書きまちがいとみて同じ方の候補にする */
const samePerson = (a: string, ar: VisitRule[] = [], b: string, br: VisitRule[] = []) => a !== b && a.length === b.length && near1(a, b) && a.slice(0, 2) === b.slice(0, 2) && ar.some((x) => br.some((y) => x.weekday === y.weekday && x.start === y.start));

/** 相性の○×の付き方から、その職員が看護師かリハビリ職かを推定する。はっきりしないときは空 */
function guessJob(short: string, lines: ClientLine[]): string {
  const rows = lines.filter((l) => l.compat?.[short] && l.jobs);
  const kind = (l: ClientLine) => [/看護/.test(l.jobs!), /OT|PT|ST|療法/i.test(l.jobs!)].join();
  const rate = (k: string) => {
    const l = rows.filter((x) => kind(x) === k);
    return l.length < 5 ? null : l.filter((x) => x.compat![short] === 'ok').length / l.length;
  };
  const ns = rate('true,false');
  const mixed = rows.filter((x) => /OT|PT|ST|療法/i.test(x.jobs!) && x.compat![short] === 'ok').length;
  if (ns === null) return '';
  return ns < 0.1 ? (mixed >= 3 ? '作業療法士' : '') : '看護師';
}

export interface BuildInput {
  sources: Source[];
  staff: Staff[];
  clients: Client[];
  vehicles: Vehicle[];
  today: string;
  /** 「同じ方」と人が選んだ結び付け。空文字は「新しい方」 */
  link: Record<string, string>;
  /** 今の表での、その利用者様の訪問の曜日と時刻。名簿に条件がない方の照合に使う */
  visits?: Record<string, VisitRule[]>;
  idOf: (key: string) => string;
}

export function buildRoster({ sources, staff, clients, vehicles, today, link, visits, idOf }: BuildInput): Roster {
  const sp: Person<StaffLine>[] = [];
  const cp: Person<ClientLine>[] = [];
  const add = <L extends { name: string }>(list: Person<L>[], line: L, from: string, partial: boolean) => {
    const p = find(list, line.name, partial);
    if (!p) {
      const n: Person<L> = { key: nameKey(line.name), keys: [nameKey(line.name)], line: { ...line }, guess: {}, from: [from], warns: [], old: false };
      list.push(n);
      return n;
    }
    if (!p.from.includes(from)) p.from.push(from);
    if (!p.keys.includes(nameKey(line.name))) p.keys.push(nameKey(line.name));
    if (nameKey(line.name).length > nameKey(p.line.name).length) p.line.name = line.name;
    for (const [k, v] of Object.entries(line)) if (blank((p.line as Record<string, unknown>)[k])) (p.line as Record<string, unknown>)[k] = v;
    return p;
  };
  const order = { table: 0, form: 1, weeks: 2 };
  const sorted = [...sources].sort((a, b) => order[a.type] - order[b.type]);
  const cars: { plate: string; number: string; name: string; from: string }[] = [];
  const shorts: string[] = [];
  const weeks: ImportWeek[] = [];
  let weeksFrom = '';
  for (const s of sorted) {
    const from = s.type === 'table' ? `${s.file}「${s.sheet}」` : s.file;
    if (s.type === 'table' && s.kind === 'staff') s.staff.forEach((l) => add(sp, l, from, true));
    if (s.type === 'table' && s.kind === 'clients') for (const l of s.clients) {
      add(cp, l, from, false);
      shorts.push(...Object.keys(l.compat ?? {}));
    }
    if (s.type === 'form') {
      if (s.staff.name) add(sp, s.staff, from, true);
      if (s.plate) cars.push({ plate: s.plate, number: s.number, name: s.staff.name, from });
    }
    if (s.type === 'weeks') {
      weeks.push(...s.weeks);
      weeksFrom ||= s.file;
    }
  }

  /* 行程表：職員の並びと勤務の曜日、利用者様といつもの訪問 */
  const recent = recentWeeks(weeks, today);
  const last4 = recent.slice(-4);
  const used = recent.length ? recent : [];
  const names = [...new Set([...last4].reverse().flatMap((w) => w.rows.map((r) => r.staff)))];
  shorts.unshift(...names);
  for (const n of names) {
    const p = add(sp, { name: n } as StaffLine, weeksFrom, true);
    p.short ??= n;
    const rows = used.flatMap((w) => w.rows.filter((r) => r.staff === n).map((r) => ({ ...r, w })));
    const on = [1, 2, 3, 4, 5, 6].filter((d) => {
      const l = rows.filter((r) => r.day === d - 1);
      return l.length > 0 && l.filter((r) => !r.allOff).length * 2 >= Math.max(l.length, used.length / 2);
    });
    if (on.length) p.guess.workdays = on;
    // いつも早く終わる方は、青い帯の始まりを勤務の終わりとみなす
    const work = rows.filter((r) => !r.allOff);
    const ends = work.flatMap((r) => r.w.items.filter((x) => x.staff === n && x.day === r.day && x.kind === 'off' && x.end >= DAY_END).map((x) => x.start));
    if (work.length >= 4 && ends.length * 10 >= work.length * 7 && mode(ends) < DAY_END - 30) p.guess.workTo = hm(mode(ends));
  }
  /* 相性の列の見出しにしかいない職員も、名簿に足す候補にする */
  const lines = sorted.flatMap((s) => (s.type === 'table' && s.kind === 'clients' ? s.clients.map((l) => ({ l, from: `${s.file}「${s.sheet}」` })) : []));
  for (const h of new Set(lines.flatMap((x) => Object.keys(x.l.compat ?? {})))) {
    const k = nameKey(h);
    if (staff.some((s) => [s.short, s.name, ...s.aliases].some((n) => n && nameKey(n) === k))) continue;
    const p = add(sp, { name: h } as StaffLine, lines.find((x) => x.l.compat?.[h])!.from, true);
    p.short ??= h;
    if (!p.line.job) p.guess.job = guessJob(h, lines.map((x) => x.l));
  }
  const known = [...staff.map((s) => ({ keys: [s.short, s.name, ...s.aliases].filter(Boolean).map(nameKey), license: s.license })), ...sp.map((p) => ({ keys: p.keys, license: p.line.job ? licenseOfJob(p.line.job) : p.guess.job ? licenseOfJob(p.guess.job) : undefined }))];
  const licOf = (n: string) => known.find((k) => k.license && k.keys.includes(nameKey(n)))?.license;
  const texts = new Map<string, { name: string; weeks: Set<number>; yellow: string[]; n: number }>();
  used.forEach((w, i) => w.items.forEach((x) => {
    if (x.kind !== 'visit') return;
    const t = texts.get(nameKey(x.text)) ?? { name: x.text, weeks: new Set(), yellow: [], n: 0 };
    t.weeks.add(i);
    t.n++;
    if (['#FFFF00', '#FF99FF'].includes(x.color)) t.yellow.push(x.color);
    texts.set(nameKey(x.text), t);
  }));
  for (const [k, t] of texts) {
    const rules = rulesFromWeeks(k, used, licOf);
    // 名簿と行程表で1文字だけ違う方は、曜日と時刻も同じなら1人にまとめる
    const twin = find(cp, t.name, false) || link[`w:${k}`] === '' ? [] : cp.filter((x) => ![...texts.keys()].some((y) => x.keys.includes(y)) && samePerson(k, rules, x.key, x.line.rules));
    if (twin.length === 1) Object.assign(twin[0], { twin: { key: k, name: t.name }, keys: [...twin[0].keys, k] });
    const p = add(cp, { name: twin[0]?.line.name ?? t.name } as ClientLine, weeksFrom, false);
    p.guess.rules = rules;
    (p.guess as { color?: string }).color = t.yellow.length * 2 > t.n ? t.yellow[0] : '';
    p.old = Math.max(...t.weeks) < used.length - 4;
    if (p.old) p.warns.push('近い4週の行程表に訪問がありません');
    if (t.n === 1) p.warns.push('行程表に1回だけ出てくるお名前です');
  }

  /* 職員の表に出す名前 */
  const shortFor = (p: Person<StaffLine>) => {
    const own = p.short ?? p.line.short;
    if (own) return own;
    const hit = shorts.filter((x) => p.keys.some((k) => k !== nameKey(x) && k.startsWith(nameKey(x)))).sort((a, b) => b.length - a.length)[0];
    return hit ?? (/[\s　]/.test(p.line.name) ? surname(p.line.name) : '');
  };

  const compare = <T extends object>(cur: T, sure: Partial<T>, guess: Partial<T>) => {
    const value = { ...cur } as Record<string, unknown>;
    const over = { ...cur } as Record<string, unknown>;
    const diffs: Row<T>['diffs'] = [];
    const fills: string[] = [];
    for (const [k, v] of Object.entries({ ...guess, ...sure })) {
      if (blank(v)) continue;
      const now = (cur as Record<string, unknown>)[k];
      if (blank(now) || (k === 'given' && marks(now as Compat) !== marks(v as Compat))) {
        value[k] = over[k] = v;
        fills.push(FIELD[k] ?? k);
      } else if (k in sure && k !== 'note' && k !== 'given' && show(k, now).normalize('NFKC').replace(/[\s-]/g, '') !== show(k, v).normalize('NFKC').replace(/[\s-]/g, '')) {
        over[k] = v;
        diffs.push([FIELD[k] ?? k, show(k, now), show(k, v)]);
      }
    }
    return { value: value as T, over: over as T, diffs, fills, state: (diffs.length ? 'diff' : fills.length ? 'fill' : 'same') as RowState };
  };
  const current = <T extends { id: string; name: string; aliases: string[] }>(list: T[], p: Person<{ name: string }>, prefix: string, extra: (x: T) => string[]): T | undefined => {
    const chosen = link[`${prefix}:${p.key}`];
    if (chosen !== undefined) return list.find((x) => x.id === chosen);
    const as: Person<{ name: string }>[] = list.map((x) => ({ ...p, key: x.id, keys: [x.name, ...extra(x), ...x.aliases].filter(Boolean).map(nameKey) }));
    const id = p.keys.map((k) => as.find((a) => a.keys.includes(k))).find(Boolean)?.key ?? (prefix === 's' ? find(as, p.line.name, true)?.key : undefined);
    return list.find((x) => x.id === id);
  };
  /** 人が「同じ方」と選んだときは、Excel の書き方を「別の書き方」に足す */
  const alias = <T extends { name: string; aliases: string[] }>(cur: T, p: Person<{ name: string }>, extra: string[]) => {
    const has = [cur.name, ...extra, ...cur.aliases].map(nameKey);
    const more = p.keys.some((k) => has.includes(k)) || extra.some((x) => p.keys.some((k) => k.startsWith(nameKey(x)))) ? [] : [p.line.name];
    if (p.twin && !has.includes(p.twin.key)) more.push(p.twin.name);
    return more.length ? { ...cur, aliases: [...cur.aliases, ...more] } : cur;
  };

  const top = Math.max(0, ...staff.map((x) => x.sort));
  const ranked = [...sp].sort((a, b) => rank(a) - rank(b));
  function rank(p: Person<StaffLine>) {
    const i = p.short ? firstOrder().indexOf(p.short) : -1;
    return i < 0 ? 100 + sp.indexOf(p) : i;
  }
  function firstOrder() {
    const w = used[used.length - 1];
    return w ? [...new Set([...w.rows.map((r) => r.staff), ...names])] : [];
  }
  let added = 0;
  const staffRows = ranked.map((p): Row<Staff> => {
    const cur = current(staff, p, 's', (x) => [x.short]);
    const { name, short: _s, note, license: _l, ...sure } = p.line;
    const plain = name.replace(/[\s　]/g, '');
    // 区切りのない4文字のお名前は、名字を2文字とみて、確かめてもらう
    const guessed = !shortFor(p) && Array.from(plain).length === 4;
    const s = shortFor(p) || (guessed ? plain.slice(0, 2) : '');
    const warns = [...p.warns];
    if (cur) {
      const base = alias(cur, p, [cur.short]);
      const r = compare({ ...base, job: jobOf(base) }, { ...sure, note } as Partial<Staff>, {});
      r.over.license = licenseOfJob(jobOf(r.over));
      return { key: p.key, ...r, state: base !== cur && r.state === 'same' ? 'fill' : r.state, fills: base !== cur ? [...r.fills, '別の書き方'] : r.fills, from: p.from, warns, pick: r.state !== 'same' || base !== cur, similar: [] };
    }
    const id = idOf(`s:${p.key}`);
    if (!p.line.job) warns.push(p.guess.job ? `職種は、相性の○×の付き方から「${p.guess.job}」とみています` : '職種が分からないので、仮に看護師にしています');
    if (guessed) warns.push(`名字は「${s}」とみています`);
    if (!s) warns.push('名字と名前の区切りが分かりません。「直す」で確かめてください');
    if (nameKey(name) === nameKey(s || '-')) warns.push('下のお名前が分かりません');
    const full = s && !/[\s　]/.test(name) && plain.length > Array.from(s).length ? `${plain.slice(0, s.length)}　${plain.slice(s.length)}` : name.replace(/ /g, '　');
    const r = compare({ ...emptyStaff(id, top + ++added), name: full, short: s || full }, {}, {});
    const job = p.line.job || p.guess.job || '看護師';
    const value = { ...r.value, ...p.guess, ...sure, job, license: licenseOfJob(job), note: note ?? '' } as Staff;
    return { key: p.key, value, over: value, state: 'new', diffs: [], fills: [], from: p.from, warns, pick: true, similar: staff.filter((x) => near1(nameKey(x.name), p.key) || nameKey(x.short) === nameKey(s || '-')).map((x) => ({ id: x.id, name: x.name })).slice(0, 4) };
  });

  const staffId = (n: string) => {
    const k = nameKey(n);
    const cur = staff.filter((x) => [x.short, x.name, ...x.aliases].some((y) => y && nameKey(y) === k));
    if (cur.length === 1) return cur[0].id;
    const rows = staffRows.filter((r) => nameKey(r.value.short) === k || nameKey(r.value.name) === k || r.key === k);
    return rows.length === 1 ? rows[0].value.id : undefined;
  };

  const seenRules = (x: Client) => visits?.[x.id] ?? [];
  const ctop = Math.max(0, ...clients.map((x) => x.sort));
  let cadded = 0;
  const clientRows = cp.map((p): Row<Client> => {
    const exact = current(clients, p, 'c', () => []);
    const like1 = exact || link[`c:${p.key}`] !== undefined ? [] : clients.filter((x) => samePerson(nameKey(x.name), [...x.rules, ...seenRules(x)], p.key, p.line.rules ?? p.guess.rules) && !cp.some((y) => y !== p && y.keys.includes(nameKey(x.name))));
    const cur = exact ?? (like1.length === 1 ? like1[0] : undefined);
    const extra = { ...(p.twin && { twin: p.twin }), ...(!exact && cur && { assumed: cur.id }) };
    const { name, compat, note, ...sure } = p.line;
    // 備考に「複数名」とある方は、行程表の★から2人で行く曜日を読む
    if (sure.rules && /複数/.test(note ?? '')) sure.rules = sure.rules.map((r) => ({ ...r, people: p.guess.rules?.find((g) => g.weekday === r.weekday)?.people ?? r.people }));
    const ok = Object.fromEntries(Object.entries(compat ?? {}).flatMap(([n, v]) => (staffId(n) ? [[staffId(n)!, v]] : [])));
    const given = Object.keys(ok).length ? { ok, memo: '', at: '', by: 'Excelの相性表' } : null;
    if (cur) {
      const base = alias(cur, p, []);
      const r = compare(base, { ...sure, note, given } as Partial<Client>, p.guess as Partial<Client>);
      // 住所が変わるときは、地図の場所を探し直してもらう
      if (r.over.address !== cur.address) Object.assign(r.over, { lat: null, lng: null });
      return { key: p.key, ...r, state: base !== cur && r.state === 'same' ? 'fill' : r.state, fills: base !== cur ? [...r.fills, '別の書き方'] : r.fills, from: p.from, warns: [], pick: r.state !== 'same' || base !== cur, similar: cur && !exact ? [{ id: cur.id, name: cur.name }] : [], ...extra };
    }
    // 1回だけのお名前は、書きまちがいかもしれない
    const like = !p.warns.some((w) => w.includes('1回だけ')) ? [] : cp.filter((x) => x !== p && near1(x.key, p.key)).map((x) => `${x.line.name}様`);
    if (like.length) p.warns.push(`似たお名前が、読み込む中にあります：${like.slice(0, 3).join('、')}`);
    const value = { ...emptyClient(idOf(`c:${p.key}`), ctop + ++cadded), ...p.guess, ...sure, name, note: note ?? '', given, aliases: p.twin ? [p.twin.name] : [] } as Client;
    return {
      key: p.key, value, over: value, state: 'new', diffs: [], fills: [], from: p.from, warns: [...p.warns], pick: !p.old,
      ...extra,
      similar: clients.filter((x) => near1(nameKey(x.name), p.key)).map((x) => ({ id: x.id, name: x.name })).slice(0, 4),
    };
  });

  const carRows: Row<Vehicle>[] = [];
  for (const c of cars) {
    if (carRows.some((r) => r.key === c.plate)) continue;
    const cur = vehicles.find((v) => v.plate === c.plate);
    const user = c.name ? staffId(c.name) ?? '' : '';
    const base = cur ?? { ...emptyVehicle(idOf(`v:${c.plate}`)), plate: c.plate, number: c.number, staffId: user };
    const r = compare(base, cur ? { staffId: user } : {}, {});
    carRows.push({ key: c.plate, ...r, diffs: r.diffs.map(([a, x, y]) => [a, nameById(x), nameById(y)]), state: cur ? r.state : 'new', from: [c.from], warns: [], pick: !cur || r.state !== 'same', similar: [] });
    // 使う人の名簿にも、空いていれば車を結び付ける
    const s = staffRows.find((x) => x.value.id === user);
    if (s && !s.value.vehicleId) {
      s.value = { ...s.value, vehicleId: base.id };
      s.over = { ...s.over, vehicleId: base.id };
      if (s.state !== 'new') s.fills.push('使う車');
      if (s.state === 'same') Object.assign(s, { state: 'fill', pick: true });
    }
  }
  function nameById(id: string) {
    return staff.find((x) => x.id === id)?.short ?? staffRows.find((x) => x.value.id === id)?.value.short ?? '';
  }

  const has = (kind: 'staff' | 'clients') => sources.some((s) => s.type === 'table' && s.kind === kind);
  const live = (x: { endDate: string }) => !x.endDate || x.endDate >= today;
  return {
    staff: staffRows, clients: clientRows, vehicles: carRows,
    missing: {
      staff: has('staff') ? staff.filter((x) => live(x) && !staffRows.some((r) => r.value.id === x.id)).map((x) => x.name) : [],
      clients: has('clients') ? clients.filter((x) => live(x) && !clientRows.some((r) => r.value.id === x.id)).map((x) => x.name) : [],
    },
  };
}
