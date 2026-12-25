import { KIND_COLOR, emptyClient, emptyDoc } from './defaults';
import { defaultCell, isActive } from './engine';
import type { ImportWeek } from './importer';
import { importDates } from './importer';
import { nameKey, newId } from './names';
import { monthOf, parseHm } from './time';
import type { Client, MonthDoc, Staff, Visit } from './types';

export interface ImportResult {
  docs: Record<string, MonthDoc>;
  newClients: Client[];
  unknownStaff: string[];
  visits: number;
}

/** 読み取った行程表を月のデータに入れる。同じ週がすでにあれば、その週だけを置き換える */
export function applyWeeks(weeks: ImportWeek[], staff: Staff[], clients: Client[], docs: Record<string, MonthDoc>): ImportResult {
  const out: Record<string, MonthDoc> = structuredClone(docs);
  const byStaff = new Map<string, Staff>();
  for (const s of staff) for (const n of [s.short, s.name, ...s.aliases]) if (n) byStaff.set(nameKey(n), s);
  const byClient = new Map<string, Client>();
  for (const c of clients) for (const n of [c.name, ...c.aliases]) if (n) byClient.set(nameKey(n), c);
  const newClients: Client[] = [];
  const unknown = new Set<string>();
  let count = 0;
  let sort = Math.max(0, ...clients.map((c) => c.sort)) + 1;

  for (const w of [...weeks].sort((a, b) => a.monday.localeCompare(b.monday))) {
    const dates = importDates(w);
    for (const m of new Set(dates.map(monthOf))) {
      const doc = (out[m] ??= emptyDoc(m));
      delete doc.prep;
      doc.visits = doc.visits.filter((v) => !dates.includes(v.date));
      doc.conference = doc.conference.filter((d) => !dates.includes(d));
      if (dates.some((d) => monthOf(d) === m)) doc.weekRevs[w.monday] = w.rev ?? { n: 1, date: w.monday };
    }
    for (const i of w.conference) out[monthOf(dates[i])].conference.push(dates[i]);
    const seen = new Set<string>();
    for (const r of w.rows) {
      const s = byStaff.get(nameKey(r.staff));
      if (!s) {
        unknown.add(r.staff);
        continue;
      }
      const date = dates[r.day];
      const doc = out[monthOf(date)];
      const row = (doc.roster[s.id] ??= {});
      const old = row[date];
      seen.add(`${s.id}/${date}`);
      const rest = old && ['－', '有'].includes(old.plan);
      if (!old || r.allOff !== !!rest) row[date] = { ...old, plan: r.allOff ? '－' : '○' };
    }
    for (const s of staff) {
      for (const d of [...dates, sunday(w.monday)]) {
        if (seen.has(`${s.id}/${d}`) || !isActive(s, d)) continue;
        const doc = (out[monthOf(d)] ??= emptyDoc(monthOf(d)));
        const row = (doc.roster[s.id] ??= {});
        if (!row[d]) row[d] = { plan: '－' };
      }
    }
    for (const it of w.items) {
      const s = byStaff.get(nameKey(it.staff));
      if (!s) continue;
      const date = dates[it.day];
      const workTo = parseHm(s.workTo);
      // 勤務時間より後の青は、名簿の勤務時間から自動で出る
      if (it.kind === 'off' && workTo !== null && it.start >= workTo - 15) continue;
      const v: Visit = { id: newId('v'), date, start: it.start, end: it.end, kind: it.kind, staffId: it.lost ? null : s.id, clientId: null };
      if (it.lost) v.fromStaffId = s.id;
      if (it.star) v.star = true;
      if (it.support) v.support = true;
      if (it.red) v.red = true;
      if (it.kind === 'visit') {
        const key = nameKey(it.text);
        let c = byClient.get(key);
        if (!c) {
          c = { ...emptyClient(newId('c'), sort++), name: it.text };
          byClient.set(key, c);
          newClients.push(c);
        }
        if (!c.color && ['#FFFF00', '#FF99FF'].includes(it.color) && newClients.includes(c)) c.color = it.color;
        v.clientId = c.id;
        // その利用者様のいつもの色と違うマスは、その訪問だけの色として残す
        if (!it.support && !it.lost && it.color !== c.color && (it.color || c.color)) v.color = it.color || KIND_COLOR.visit;
        count++;
      } else {
        if (it.text) v.title = it.text;
        if (it.color) v.color = it.color;
      }
      out[monthOf(date)].visits.push(v);
    }
  }
  // 取り込んだ週の外の日も、勤務表に空きができないようにする
  for (const doc of Object.values(out)) {
    for (const s of staff) {
      const row = doc.roster[s.id];
      if (!row) continue;
      for (let i = 1; i <= 31; i++) {
        const d = `${doc.month}-${String(i).padStart(2, '0')}`;
        if (Number.isNaN(Date.parse(d)) || new Date(`${d}T00:00:00Z`).getUTCDate() !== i) continue;
        if (!row[d] && isActive(s, d)) row[d] = defaultCell(s, d);
      }
    }
  }
  return { docs: out, newClients, unknownStaff: [...unknown], visits: count };
}

const sunday = (monday: string) => {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};
