import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { buildStaffView } from '@/lib/staffView';
import { addMonths, monthOf, todayJst } from '@/lib/time';
import { getClients, getHolidays, getSettings, latestPublications } from './data';
import { HttpError } from './http';

/** 閲覧用アドレスが今も有効かを確かめる */
export async function checkShare(token: string) {
  const settings = await getSettings();
  const a = Buffer.from(token);
  const b = Buffer.from(settings.shareToken);
  if (!b.length || a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(404, 'このアドレスは新しくなりました。グループLINEの新しいリンクから開いてください');
  return settings;
}

export async function staffView(token: string, date: string) {
  const settings = await checkShare(token);
  const month = monthOf(date);
  const [pubs, clients, holidays] = await Promise.all([latestPublications([-1, 0, 1].map((n) => addMonths(month, n))), getClients(), getHolidays()]);
  const places = Object.fromEntries(clients.filter((c) => c.lat !== null && c.lng !== null).map((c) => [c.id, { lat: c.lat!, lng: c.lng! }]));
  return buildStaffView(pubs, places, settings, holidays, todayJst());
}
