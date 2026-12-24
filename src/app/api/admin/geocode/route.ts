import { requireAdmin } from '@/server/auth';
import { HttpError, api } from '@/server/http';

const CITY_ONLY = /^(?:.{2,3}[都道府県])?(?:[^市区町村郡]+郡[^市区町村]+[町村]|[^市]+市|[^市区]+区)?$/;

/** 住所から地図の場所を探す（国土地理院）。町名までの住所は、町の中心あたりになる */
export const GET = api(async (req) => {
  await requireAdmin();
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 200);
  if (!q) throw new HttpError(400, '住所を入れてください');
  let list: { geometry: { coordinates: [number, number] }; properties: { title: string } }[];
  try {
    const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    list = await res.json();
  } catch (e) {
    console.error('住所検索', e);
    throw new HttpError(502, '地図の住所検索につながりませんでした。少し待ってからお試しください');
  }
  // 別の市の同じ町名を拾わないよう、入れた住所と前から長く一致するものを選ぶ
  const same = (t: string) => {
    let i = 0;
    while (i < t.length && i < q.length && t[i] === q[i]) i++;
    return i;
  };
  const best = (Array.isArray(list) ? list : []).sort((a, b) => same(b.properties.title) - same(a.properties.title))[0];
  // 町名が見つからず市の中心が返ったときは、まちがった場所に立てずに「見つからない」とする
  if (best && best.properties.title.length < q.length && CITY_ONLY.test(best.properties.title)) return { found: null };
  return best ? { found: { lat: best.geometry.coordinates[1], lng: best.geometry.coordinates[0], title: best.properties.title } } : { found: null };
});
