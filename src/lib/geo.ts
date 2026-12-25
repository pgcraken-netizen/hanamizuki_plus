export interface Found { lat: number; lng: number; title: string }
export interface GsiHit { geometry: { coordinates: [number, number] }; properties: { title: string } }

/** 都道府県と郡を外し、ケ・ヶ・が、ノ・の などの書き方の違いをそろえる */
const plain = (s: string) => s.normalize('NFKC').replace(/\s/g, '').replace(/^(?:東京都|北海道|(?:京都|大阪)府|.{2,3}県)/, '').replace(/^[^市区町村]{1,4}郡/, '').replace(/[ヶケヵ]/g, 'が').replace(/[ノ之]/g, 'の');
/** 市区町村まで。「四日市市」「町田市」のような名前にも合わせる */
const CITY = /^.[^市区町村]*市?[市区町村]/;

/**
 * 住所検索の結果から、入れた住所に合う場所を選ぶ。
 * まちがった場所にピンを立てないよう、市区町村が違うものや、町名が合わないものは「見つからない」とする。
 */
export function pickPlace(q: string, hits: GsiHit[]): Found | null {
  const want = plain(q);
  const city = CITY.exec(want)?.[0] ?? '';
  const town = want.slice(city.length).split(/[0-9]/)[0];
  let best: { hit: GsiHit; same: number; len: number } | null = null;
  for (const hit of hits) {
    const t = plain(hit.properties.title);
    if (!t.startsWith(city)) continue;
    let same = 0;
    while (same < t.length && same < want.length && t[same] === want[same]) same++;
    if ((same - city.length) * 2 < town.length) continue;
    // 同じだけ一致するなら、余分な言葉（消防署など）が付かない短いほう
    if (!best || same > best.same || (same === best.same && t.length < best.len)) best = { hit, same, len: t.length };
  }
  return best && { lat: best.hit.geometry.coordinates[1], lng: best.hit.geometry.coordinates[0], title: best.hit.properties.title };
}
