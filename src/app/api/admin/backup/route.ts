import { todayJst } from '@/lib/time';
import { requireAdmin } from '@/server/auth';
import { dumpAll, getBackup, listBackups, restoreAll } from '@/server/data';
import { HttpError, api } from '@/server/http';

export const maxDuration = 60;

const file = (data: Buffer, name: string) =>
  new Response(new Uint8Array(data), { headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });

export const GET = api(async (req) => {
  await requireAdmin();
  const p = new URL(req.url).searchParams;
  if (p.get('now')) return file(await dumpAll(), `hanamizuki-hikae-${todayJst()}.json.gz`);
  const id = p.get('id');
  if (id) {
    const data = await getBackup(Number(id));
    if (!data) throw new HttpError(404, 'その控えが見つかりません');
    return file(data, `hanamizuki-hikae-${id}.json.gz`);
  }
  return { backups: await listBackups() };
});

/** 送られたファイル、または保存されている控え（?id=）から戻す */
export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const id = new URL(req.url).searchParams.get('id');
  const data = id ? await getBackup(Number(id)) : Buffer.from(await req.arrayBuffer());
  if (!data?.length) throw new HttpError(400, 'ファイルを選んでください');
  await restoreAll(data, admin.name);
});
