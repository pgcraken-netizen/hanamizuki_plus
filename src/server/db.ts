import 'server-only';
import { Pool, type PoolClient, types } from 'pg';

types.setTypeParser(1082, (v) => v); // date は文字のまま扱う

/** 専用のスキーマに置く。Supabase の公開 API は public スキーマだけを出すため、外からは読めない */
const SCHEMA = `
create schema if not exists hana;
create table if not exists hana.settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists hana.admins (id text primary key, login text unique not null, name text not null, pass text not null, created_at timestamptz not null default now());
create table if not exists hana.sessions (token text primary key, admin_id text not null references hana.admins(id) on delete cascade, expires_at timestamptz not null);
create table if not exists hana.login_attempts (login text primary key, fails int not null, last_at timestamptz not null);
create table if not exists hana.staff (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists hana.clients (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists hana.vehicles (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists hana.months (month text primary key, doc jsonb not null, rev int not null default 1, created_at timestamptz not null default now(), created_by text not null default '', updated_at timestamptz not null default now(), updated_by text not null default '');
create table if not exists hana.publications (id bigserial primary key, month text not null, version int not null, doc jsonb not null, names jsonb not null, changes jsonb not null default '[]', reason text not null default '', line_text text not null default '', published_at timestamptz not null default now(), published_by text not null default '', unique (month, version));
create table if not exists hana.records (staff_id text not null, date date not null, data jsonb not null, updated_at timestamptz not null default now(), updated_by text not null default '', primary key (staff_id, date));
create table if not exists hana.record_history (id bigserial primary key, staff_id text not null, date date not null, data jsonb not null, at timestamptz not null default now(), by text not null default '');
create table if not exists hana.ahead (id text primary key, day date not null, data jsonb not null);
create index if not exists ahead_day on hana.ahead (day);
create table if not exists hana.home_keys (staff_id text primary key, token text not null, updated_at timestamptz not null default now());
create table if not exists hana.backups (id bigserial primary key, day date not null, note text not null default '', data bytea not null, created_at timestamptz not null default now());
create table if not exists hana.audit (id bigserial primary key, at timestamptz not null default now(), by text not null, action text not null, detail text not null default '');
`;

const g = globalThis as unknown as { __hanaPool?: Pool; __hanaReady?: Promise<void> };

export class NoDatabaseError extends Error {
  constructor() {
    super('データベースがまだつながっていません');
  }
}

// 東京の保存場所（HANA_DATABASE_URL、または Vercel で Connection Name を TOKYO にしたもの）があれば、先に使う
export const databaseUrl = () => [process.env.HANA_DATABASE_URL, process.env.TOKYO_POSTGRES_URL, process.env.DATABASE_URL, process.env.POSTGRES_URL].find((u) => u && /^postgres(ql)?:\/\//.test(u)) ?? '';

function pool(): Pool {
  if (g.__hanaPool) return g.__hanaPool;
  const raw = databaseUrl();
  if (!raw) throw new NoDatabaseError();
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', ''].includes(url.hostname);
  // sslmode は pg 側の解釈に任せず、ここで決める。通信は必ず暗号化する。
  // Supabase は独自の認証局を使うため、CA を渡されたときだけ証明書まで検証する
  for (const k of ['sslmode', 'supa', 'pgbouncer', 'channel_binding']) url.searchParams.delete(k);
  const ca = process.env.DATABASE_CA_CERT;
  g.__hanaPool = new Pool({
    connectionString: url.toString(),
    max: 5,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
    ssl: local ? false : ca ? { ca } : { rejectUnauthorized: !/supabase\.(co|com)$/.test(url.hostname) },
  });
  return g.__hanaPool;
}

async function ready() {
  g.__hanaReady ??= (async () => {
    const c = await pool().connect();
    try {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(726001)');
      await c.query(SCHEMA);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  })().catch((e) => {
    g.__hanaReady = undefined;
    throw e;
  });
  await g.__hanaReady;
}

/** 表を作らずに、つながった先の様子だけを見る。other は、このアプリ以外の表の数 */
export async function peek(): Promise<{ ready: boolean; other: number }> {
  const [r] = (await pool().query(`select to_regclass('hana.admins') is not null as made,
    (select count(*)::int from information_schema.tables where table_schema = 'public') as other`)).rows as { made: boolean; other: number }[];
  return { other: r.other, ready: r.made && (await pool().query('select 1 from hana.admins limit 1')).rows.length > 0 };
}

export async function q<T = Record<string, unknown>>(sql: string, args: unknown[] = []): Promise<T[]> {
  await ready();
  return (await pool().query(sql, args)).rows as T[];
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ready();
  const c = await pool().connect();
  try {
    await c.query('begin');
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
