import { newId } from '@/lib/names';
import type { Settings } from '@/lib/types';
import { checkPassword, hashPassword, randomToken, requireAdmin } from '@/server/auth';
import { audit, saveSettings } from '@/server/data';
import { q, tx } from '@/server/db';
import { HttpError, api, body } from '@/server/http';

export const GET = api(async () => {
  await requireAdmin();
  const admins = await q('select id, login, name from hana.admins order by created_at');
  const log = (await q<{ at: Date }>('select at, by, action, detail from hana.audit order by id desc limit 60')).map((r) => ({ ...r, at: r.at.toISOString() }));
  return { admins, log };
});

const num = (v: unknown, lo: number, hi: number, label: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `${label}の数字を確かめてください`);
  return n;
};

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const b = await body<{ action: string; settings?: Partial<Settings>; id?: string; login?: string; name?: string; password?: string }>(req);
  if (b.action === 'reissue') {
    const s = await saveSettings({ shareToken: randomToken(24) }, admin.name);
    await audit(admin.name, '閲覧用アドレスを新しくした');
    return { settings: s };
  }
  if (b.action === 'save') {
    const s = b.settings ?? {};
    const patch: Partial<Settings> = {};
    if (s.stationName !== undefined) patch.stationName = String(s.stationName).slice(0, 80);
    if (s.stationAddress !== undefined) patch.stationAddress = String(s.stationAddress).slice(0, 200);
    if (s.stationLat !== undefined && s.stationLng !== undefined) {
      patch.stationLat = s.stationLat === null ? null : num(s.stationLat, -90, 90, '緯度');
      patch.stationLng = s.stationLng === null ? null : num(s.stationLng, -180, 180, '経度');
    }
    if (s.busyCount !== undefined) patch.busyCount = num(s.busyCount, 1, 30, '件数');
    if (s.yenPerKm !== undefined) patch.yenPerKm = num(s.yenPerKm, 0, 1000, '1kmあたりの金額');
    return { settings: await saveSettings(patch, admin.name) };
  }
  if (b.action === 'addAdmin') {
    const login = String(b.login ?? '').trim().toLowerCase();
    const name = String(b.name ?? '').trim().slice(0, 40);
    if (!login || !name) throw new HttpError(400, 'お名前とログインIDを入れてください');
    const pass = await hashPassword(checkPassword(b.password));
    const added = await q('insert into hana.admins (id, login, name, pass) values ($1, $2, $3, $4) on conflict (login) do nothing returning id', [newId('a'), login, name, pass]);
    if (!added.length) throw new HttpError(409, 'そのログインIDはもう使われています');
    await audit(admin.name, '管理者を追加', name);
    return;
  }
  if (b.action === 'password') {
    const pass = await hashPassword(checkPassword(b.password));
    await tx(async (c) => {
      await c.query('update hana.admins set pass = $2 where id = $1', [admin.id, pass]);
    });
    await audit(admin.name, '自分のパスワードを変更');
    return;
  }
  if (b.action === 'removeAdmin') {
    if (b.id === admin.id) throw new HttpError(400, '自分自身は外せません');
    await tx(async (c) => {
      await c.query('delete from hana.sessions where admin_id = $1', [b.id]);
      await c.query('delete from hana.admins where id = $1', [b.id]);
    });
    await audit(admin.name, '管理者を外した');
    return;
  }
  throw new HttpError(400, '操作が分かりませんでした');
});
