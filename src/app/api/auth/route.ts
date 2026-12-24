import { checkPassword, endSession, hashPassword, login, startSession } from '@/server/auth';
import { tx } from '@/server/db';
import { HttpError, api, body } from '@/server/http';
import { newId } from '@/lib/names';

interface In {
  action: 'setup' | 'login' | 'logout';
  login?: string;
  name?: string;
  password?: string;
}

export const POST = api(async (req) => {
  const b = await body<In>(req);
  if (b.action === 'logout') {
    await endSession();
    return;
  }
  const id = String(b.login ?? '').trim().toLowerCase();
  if (b.action === 'login') {
    await startSession((await login(id, String(b.password ?? ''))).id);
    return;
  }
  if (b.action !== 'setup') throw new HttpError(400, '操作が分かりませんでした');
  const name = String(b.name ?? '').trim().slice(0, 40);
  if (!id || id.length > 100 || !name) throw new HttpError(400, 'お名前とログインIDを入れてください');
  const pass = await hashPassword(checkPassword(b.password));
  const adminId = newId('a');
  // 最初の1人だけが作れる。同時に押されても1人になるよう、順番に処理する
  await tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(726002)');
    if ((await c.query('select 1 from hana.admins limit 1')).rowCount) throw new HttpError(409, '管理者はもう登録されています。ログインしてください');
    await c.query('insert into hana.admins (id, login, name, pass) values ($1, $2, $3, $4)', [adminId, id, name, pass]);
  });
  await startSession(adminId);
});
