import 'server-only';
import { NextResponse } from 'next/server';
import { NoDatabaseError } from './db';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response | object | void>;

/** API の共通処理。書き込みは同じサイトからの送信だけを受け付ける */
export function api<C = unknown>(fn: Handler<C>) {
  return async (req: Request, ctx: C) => {
    try {
      if (req.method !== 'GET') {
        const origin = req.headers.get('origin');
        const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
        if (!origin || new URL(origin).host !== host) throw new HttpError(403, '別のサイトからの操作は受け付けていません');
      }
      const out = await fn(req, ctx);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof NoDatabaseError) return NextResponse.json({ error: e.message, code: 'no_database' }, { status: 503 });
      console.error(e instanceof Error ? e.stack : e);
      return NextResponse.json({ error: 'うまく処理できませんでした。少し待ってからもう一度お試しください' }, { status: 500 });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const v = await req.json();
    if (v && typeof v === 'object') return v as T;
  } catch {
    /* 下でまとめて知らせる */
  }
  throw new HttpError(400, '送られた内容を読めませんでした');
}

export const isMonth = (s: unknown): s is string => typeof s === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
