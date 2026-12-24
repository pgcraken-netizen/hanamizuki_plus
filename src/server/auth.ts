import 'server-only';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies } from 'next/headers';
import { q } from './db';
import { HttpError } from './http';

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const COOKIE = 'hana_admin';
const DAYS = 30;
const MAX_FAILS = 8;
const LOCK_MIN = 15;

export interface Admin {
  id: string;
  login: string;
  name: string;
}

const hash = (t: string) => createHash('sha256').update(t).digest('hex');
export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url');

export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`;
}

async function verify(p: string, stored: string) {
  const [salt, key] = stored.split(':');
  const a = await scrypt(p, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(a, Buffer.from(key, 'hex'));
}

export function checkPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw new HttpError(400, 'パスワードは8文字以上にしてください');
  return p;
}

export async function startSession(adminId: string) {
  const token = randomToken(32);
  await q('delete from hana.sessions where expires_at < now()');
  await q(`insert into hana.sessions (token, admin_id, expires_at) values ($1, $2, now() + interval '${DAYS} days')`, [hash(token), adminId]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production' && !process.env.HANA_INSECURE_COOKIE, sameSite: 'lax', path: '/', maxAge: DAYS * 86400 });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await q('delete from hana.sessions where token = $1', [hash(token)]);
  jar.delete(COOKIE);
}

export async function currentAdmin(): Promise<Admin | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [a] = await q<Admin>('select a.id, a.login, a.name from hana.sessions s join hana.admins a on a.id = s.admin_id where s.token = $1 and s.expires_at > now()', [hash(token)]);
  return a ?? null;
}

export async function requireAdmin(): Promise<Admin> {
  const a = await currentAdmin();
  if (!a) throw new HttpError(401, 'もう一度ログインしてください');
  return a;
}

export async function login(loginId: string, password: string): Promise<Admin> {
  const key = loginId.trim().toLowerCase();
  const [att] = await q<{ fails: number; locked: boolean }>(`select fails, last_at > now() - interval '${LOCK_MIN} minutes' as locked from hana.login_attempts where login = $1`, [key]);
  if (att && att.locked && att.fails >= MAX_FAILS) throw new HttpError(429, `間違いが続いたため、${LOCK_MIN}分ほど待ってからお試しください`);
  const [row] = await q<Admin & { pass: string }>('select id, login, name, pass from hana.admins where login = $1', [key]);
  if (!row || !(await verify(password, row.pass))) {
    await q(
      `insert into hana.login_attempts (login, fails, last_at) values ($1, 1, now())
       on conflict (login) do update set fails = case when hana.login_attempts.last_at > now() - interval '${LOCK_MIN} minutes' then hana.login_attempts.fails + 1 else 1 end, last_at = now()`,
      [key],
    );
    throw new HttpError(401, 'ログインIDかパスワードが違うようです');
  }
  await q('delete from hana.login_attempts where login = $1', [key]);
  return { id: row.id, login: row.login, name: row.name };
}

export async function hasAdmin() {
  return (await q('select 1 from hana.admins limit 1')).length > 0;
}
