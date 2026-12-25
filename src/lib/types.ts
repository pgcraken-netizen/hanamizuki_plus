/** 訪問の担当を決めるときの職種の区分。看護師／リハビリ職／訪問看護をしない職種 */
export type License = 'Ns' | 'OT' | 'other';

export interface Period {
  from: string;
  to: string;
  note: string;
}

export interface Staff {
  id: string;
  name: string;
  /** 行程表・勤務表に出す短い名前 */
  short: string;
  /** 表記ゆれ（取り込みのときに同じ人として扱う名前） */
  aliases: string[];
  /** 職種（看護師、社会福祉士、事務など）。自由に書ける。区分の license はここから決まる */
  job?: string;
  license: License;
  employment: string;
  /** 勤務曜日。0=日 … 6=土 */
  workdays: number[];
  workFrom: string;
  workTo: string;
  transport: string;
  vehicleId: string;
  color: string;
  sort: number;
  startDate: string;
  endDate: string;
  leaves: Period[];
  homeAddress: string;
  homeLat: number | null;
  homeLng: number | null;
  /** 訪問以外の時間を薄い緑で表す職員（行程表の見た目に合わせる） */
  tint: boolean;
  /** 勤務表に行を出すか */
  inRoster: boolean;
  /** 勤務表での並び。0 なら行程表と同じ */
  rosterSort: number;
  note: string;
}

export interface VisitRule {
  weekday: number;
  start: string;
  minutes: number;
  license: License | 'any';
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'bimonthly';
  /** 何人で訪問するか */
  people: number;
  note: string;
}

export interface Client {
  id: string;
  name: string;
  aliases: string[];
  postal: string;
  address: string;
  /** 訪問する職種。名簿に書かれたとおり（例「月看護師・金OT」）。曜日ごとの区分は rules に入る */
  jobs?: string;
  lat: number | null;
  lng: number | null;
  rules: VisitRule[];
  /** 行程表の色。空なら通常の灰色 */
  color: string;
  startDate: string;
  endDate: string;
  leaves: Period[];
  sort: number;
  note: string;
  /** 相性表のExcelから読んだ○×。③で「先月の内容」の代わりに見せるだけで、押すまで確定しない */
  given?: Compat | null;
}

export interface Vehicle {
  id: string;
  number: string;
  plate: string;
  staffId: string;
  active: boolean;
  note: string;
  oil: { km: string; date: string }[];
}

export type VisitKind = 'visit' | 'clerk' | 'office' | 'meeting' | 'training' | 'sales' | 'other' | 'off' | 'free';

export interface Visit {
  id: string;
  date: string;
  start: number;
  end: number;
  kind: VisitKind;
  /** null は「担当がまだ」 */
  staffId: string | null;
  /** 担当が休みになって外れたときの、元の担当 */
  fromStaffId?: string | null;
  clientId?: string | null;
  title?: string;
  color?: string;
  /** ★ 2人で訪問するときの、もう1人 */
  star?: boolean;
  /** 水色 引き継ぎなどで付くもう1人 */
  support?: boolean;
  /** 変更した所（赤字） */
  red?: boolean;
  /** 作成時に人の目で確かめてほしい訪問 */
  check?: string;
  /** 従業員にも見えるメモ */
  note?: string;
}

export type PlanMark = '○' | '－' | '有' | '△' | '▽';

export interface RosterCell {
  plan: string;
  actual?: string;
  /** 濃いピンクの「－」 */
  strong?: boolean;
  note?: string;
}

export interface Compat {
  ok: Record<string, 'ok' | 'ng'>;
  memo: string;
  at: string;
  by: string;
}

/** 名簿の確認や保留を、いつ誰が付けたか */
export interface Stamp {
  at: string;
  by: string;
}
export type HoldKind = 'staff' | 'clients' | 'compat';
export interface Hold extends Stamp {
  memo: string;
}

export interface MonthDoc {
  month: string;
  visits: Visit[];
  /** roster[staffId][date] */
  roster: Record<string, Record<string, RosterCell>>;
  /** その月に確認が済んだ利用者様だけが入る */
  compat: Record<string, Compat>;
  /** 「カンファレンス」を出す日 */
  conference: string[];
  /** 週（月曜の日付）ごとの更新回数と更新日 */
  weekRevs: Record<string, { n: number; date: string }>;
  memo: string;
  /** 名簿と相性を確かめている途中で、まだ予定を作っていない月 */
  prep?: boolean;
  /** 職員と利用者様の顔ぶれを確かめた記録 */
  checked?: Partial<Record<'staff' | 'clients', Stamp>>;
  /** まだ決められないことの控え。職員または利用者様の id ごと */
  hold?: Partial<Record<HoldKind, Record<string, Hold>>>;
}

/** 先の予定の確かさ。未確認＝いつもどおりに写しただけ／仮予定／確定 */
export type AheadState = 'unchecked' | 'tentative' | 'fixed';
export type AheadSpot = Pick<Visit, 'date' | 'start' | 'end' | 'kind' | 'staffId' | 'clientId' | 'title' | 'star' | 'support' | 'note'>;

/** まだ作っていない月への予定。いつもの予定（写し）との違いだけを持つ */
export interface Ahead {
  id: string;
  /** もとになる、いつもの予定。null は追加 */
  was: AheadSpot | null;
  /** 変える所だけ。追加のときは全部 */
  set: Partial<AheadSpot>;
  cancel?: boolean;
  state: AheadState;
  memo: string;
  /** この日（期間）だけの変更。次の月へは写さない */
  once: boolean;
  at: string;
  by: string;
}

export interface MonthRow {
  month: string;
  doc: MonthDoc;
  rev: number;
  createdAt: string;
  createdBy: string;
  publishedVersion: number;
  publishedAt: string | null;
  publishedBy: string | null;
}

export type Op =
  | { t: 'put'; visit: Visit }
  | { t: 'del'; id: string }
  | { t: 'roster'; staffId: string; date: string; cell: RosterCell | null }
  | { t: 'compat'; clientId: string; value: Compat | null }
  | { t: 'conference'; date: string; on: boolean }
  | { t: 'memo'; memo: string }
  | { t: 'checked'; kind: 'staff' | 'clients'; value: Stamp | null }
  | { t: 'hold'; kind: HoldKind; id: string; value: Hold | null }
  /** 予定をまるごと入れ替える（案を選んだとき） */
  | { t: 'build'; visits: Visit[]; roster: MonthDoc['roster']; conference: string[]; prep?: boolean };

export interface Change {
  type: 'add' | 'cancel' | 'staff' | 'time' | 'date' | 'other' | 'roster';
  date: string;
  visitId?: string;
  staffId?: string | null;
  before?: Pick<Visit, 'date' | 'start' | 'end' | 'staffId' | 'clientId' | 'title'> | null;
  after?: Pick<Visit, 'date' | 'start' | 'end' | 'staffId' | 'clientId' | 'title'> | null;
  text?: string;
}

export interface Names {
  staff: Record<string, { short: string; name: string; license: License; job?: string; color: string; sort: number; tint: boolean; workdays: number[]; workTo: string; inRoster?: boolean; rosterSort?: number }>;
  clients: Record<string, { name: string; color: string }>;
}

export interface Publication {
  id: number;
  month: string;
  version: number;
  doc: MonthDoc;
  names: Names;
  changes: Change[];
  reason: string;
  lineText: string;
  publishedAt: string;
  publishedBy: string;
}

export interface VisitRecord {
  car: 'company' | 'private' | 'none' | 'other';
  carNote: string;
  vehicleId: string;
  meterStart: string;
  meterEnd: string;
  km: string;
  route: string;
  rideStart: string;
  rideEnd: string;
  toll: string;
  diff: 'same' | 'changed';
  diffNote: string;
}

export interface RecordRow {
  staffId: string;
  date: string;
  data: VisitRecord;
  updatedAt: string;
  updatedBy: string;
}

export interface Settings {
  shareToken: string;
  stationName: string;
  stationAddress: string;
  stationLat: number | null;
  stationLng: number | null;
  /** 1日にこの件数以上なら知らせる */
  busyCount: number;
  yenPerKm: number;
}

export interface Holiday {
  date: string;
  name: string;
}
