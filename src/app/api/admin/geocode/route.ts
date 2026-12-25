import { requireAdmin } from '@/server/auth';
import { HttpError, api } from '@/server/http';
import { pickPlace, type GsiHit } from '@/lib/geo';

/** 住所から地図の場所を探す（国土地理院）。町名までの住所は、町の中心あたりになる */
export const GET = api(async (req) => {
  await requireAdmin();
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 200);
  if (!q) throw new HttpError(400, '住所を入れてください');
  let list: GsiHit[];
  try {
    const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    list = await res.json();
  } catch (e) {
    console.error('住所検索', e);
    throw new HttpError(502, '地図の住所検索につながりませんでした。少し待ってからお試しください');
  }
  return { found: pickPlace(q, Array.isArray(list) ? list : []) };
});
