import { getStaff, homeKeyOf } from '@/server/data';
import { HttpError, api, body } from '@/server/http';
import { checkShare, sameText } from '@/server/staff';

/** 本人用リンクを開いた端末にだけ、本人の自宅の場所を返す。名前を選んだだけでは返さない */
export const POST = api<{ params: Promise<{ token: string }> }>(async (req, { params }) => {
  await checkShare((await params).token);
  const { staffId, key } = await body<{ staffId: string; key: string }>(req);
  if (typeof staffId !== 'string' || typeof key !== 'string' || !sameText(key, await homeKeyOf(staffId))) throw new HttpError(403, 'この本人用リンクは使えなくなりました。管理者に新しいリンクをもらってください');
  const s = (await getStaff()).find((x) => x.id === staffId);
  return { home: s && s.homeLat !== null && s.homeLng !== null ? { lat: s.homeLat, lng: s.homeLng } : null };
});
