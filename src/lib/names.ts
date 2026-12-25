const VARIANTS: [RegExp, string][] = [
  [/[斉齋齊]/g, '斎'],
  [/[邉邊]/g, '辺'],
  [/髙/g, '高'],
  [/﨑/g, '崎'],
  [/澤/g, '沢'],
  [/濵|濱/g, '浜'],
  [/眞/g, '真'],
  [/惠/g, '恵'],
  [/[ヶケ]/g, 'ヶ'],
  [/吉|𠮷/g, '吉'],
  [/[\s　]/g, ''],
];

/** 表記ゆれをそろえた、照合用の名前 */
export function nameKey(s: string) {
  let out = s.normalize('NFKC');
  for (const [re, to] of VARIANTS) out = out.replace(re, to);
  return out;
}

/** 名字の1文字など、地図のピンに添える文字 */
export const surnameInitial = (s: string) => Array.from(s)[0] ?? '';

/** 個人車の届や経路で使う「〇〇様」の形。名字が分からないときは全体を使う */
export function surname(full: string) {
  const parts = full.split(/[\s　]+/);
  return parts.length > 1 ? parts[0] : full;
}

let counter = 0;
export function newId(prefix: string) {
  counter = (counter + 1) % 46656;
  const rnd = globalThis.crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}_${rnd[0].toString(36)}${rnd[1].toString(36)}${counter.toString(36)}`;
}
