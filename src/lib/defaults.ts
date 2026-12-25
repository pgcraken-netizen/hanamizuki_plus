import type { Client, License, MonthDoc, Settings, Staff, Vehicle, VisitRecord, VisitRule } from './types';

/** 職員の色。隣り合っても見分けやすい並び。地図では名字の1文字も添える */
export const STAFF_COLORS = ['#C21A4B', '#1F6FB2', '#2E8B57', '#D97706', '#7C3AED', '#0E8A9A', '#B45309', '#DB2777', '#4D7C0F', '#475569', '#0369A1', '#9F1239'];

export const LIC: Record<VisitRule['license'], string> = { Ns: '看護師', OT: '作業療法士', other: 'その他の職種', any: 'どちらでも' };
export const JOBS = ['看護師', '准看護師', '保健師', '作業療法士', '理学療法士', '言語聴覚士', '社会福祉士', '精神保健福祉士', '介護福祉士', '介護支援専門員', '看護補助者', '事務'];

/** 職種から、訪問の担当を決めるときの区分を決める */
export function licenseOfJob(job: string): License {
  const s = job.normalize('NFKC').replace(/\s/g, '');
  if (/看護補助|看護助手/.test(s)) return 'other';
  if (/看護|保健師|ナース|^Ns\.?$/i.test(s) && !/精神保健福祉/.test(s)) return 'Ns';
  return /療法|聴覚|リハ|^(OT|PT|ST)$/i.test(s) ? 'OT' : 'other';
}
export const jobOf = (s: { job?: string; license: License }) => s.job || LIC[s.license];

/** 利用者様を訪問する職種。書かれていなければ、曜日ごとの条件から出す */
export const jobsText = (c: Pick<Client, 'jobs' | 'rules'>) => c.jobs || [...new Set(c.rules.map((r) => (r.license === 'any' ? '看護師・作業療法士' : LIC[r.license])))].join('・');

export const emptyStaff = (id: string, sort: number): Staff => ({
  id, name: '', short: '', aliases: [], job: '', license: 'Ns', employment: '常勤', workdays: [1, 2, 3, 4, 5], workFrom: '8:30', workTo: '17:30',
  transport: '車', vehicleId: '', color: STAFF_COLORS[sort % STAFF_COLORS.length], sort, startDate: '', endDate: '', leaves: [],
  homeAddress: '', homeLat: null, homeLng: null, tint: false, inRoster: true, rosterSort: 0, note: '',
});

export const emptyClient = (id: string, sort: number): Client => ({
  id, name: '', aliases: [], postal: '', address: '', jobs: '', lat: null, lng: null, rules: [], color: '', startDate: '', endDate: '', leaves: [], sort, note: '', given: null,
});

export const emptyVehicle = (id: string): Vehicle => ({ id, number: '', plate: '', staffId: '', active: true, note: '', oil: [] });

export const emptyDoc = (month: string): MonthDoc => ({ month, visits: [], roster: {}, compat: {}, conference: [], weekRevs: {}, memo: '' });

export const emptyRecord = (): VisitRecord => ({
  car: 'company', carNote: '', vehicleId: '', meterStart: '', meterEnd: '', km: '', route: '', rideStart: '', rideEnd: '', toll: '', diff: 'same', diffNote: '',
});

export const defaultSettings = (): Settings => ({
  shareToken: '', stationName: '訪問看護ステーション花みずきプラス', stationAddress: '', stationLat: null, stationLng: null, busyCount: 6, yenPerKm: 20,
});

export const MARKS = ['○', '－', '有', '△', '▽'];
export const ACTUALS = ['', '会', '健'];

export const KIND_LABEL: Record<string, string> = {
  visit: '訪問', clerk: '書記', office: '事務所', meeting: '会議・面談・契約', training: '研修・健康診断', sales: '営業', other: 'ほかの業務', off: 'お休み・時間外', free: '自由に書く',
};

export const KIND_COLOR: Record<string, string> = {
  visit: '#D9D9D9', clerk: '#FF66CC', office: '#CCCCFF', meeting: '#CCCCFF', training: '#FFC000', sales: '#60F5FC', other: '#00FF00', off: '#00B0F0', free: '#FFFFFF',
};
export const SUPPORT_COLOR = '#DEEBF7';
export const TINT_COLOR = '#E2EFDA';
export const LUNCH_COLOR = '#FFCCFF';
