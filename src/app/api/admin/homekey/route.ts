import { requireAdmin } from '@/server/auth';
import { getSettings, homeKey } from '@/server/data';
import { HttpError, api, body } from '@/server/http';

/** 本人のスマホにだけ自宅を出すためのリンク。鍵は # のあとに置き、サーバーの記録に残さない */
export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { staffId, renew } = await body<{ staffId: string; renew?: boolean }>(req);
  if (typeof staffId !== 'string' || !staffId) throw new HttpError(400, '職員を選んでください');
  const [key, { shareToken }] = [await homeKey(staffId, renew === true, admin.name), await getSettings()];
  return { path: `/s/${shareToken}/record#me=${encodeURIComponent(staffId)}.${key}` };
});
