import { describe, expect, it } from 'vitest';
import { pickPlace } from '@/lib/geo';

const hits = (...t: string[]) => t.map((title, i) => ({ geometry: { coordinates: [139 + i, 36] as [number, number] }, properties: { title } }));
const pick = (q: string, ...t: string[]) => pickPlace(q, hits(...t))?.title ?? null;

describe('住所から地図の場所を選ぶ', () => {
  it('県名がなくても町を選び、似た名前の施設は選ばない', () => {
    expect(pick('宇都宮市中央', '宇都宮市中央消防署', '栃木県宇都宮市中央')).toBe('栃木県宇都宮市中央');
    expect(pick('栃木県宇都宮市中央9-9-9', '栃木県宇都宮市中央', '栃木県宇都宮市中央一丁目')).toBe('栃木県宇都宮市中央');
  });
  it('書き方の違いと郡の有無をそろえる', () => {
    expect(pick('栃木県宇都宮市西一ノ沢', '栃木県宇都宮市西一の沢町')).toBe('栃木県宇都宮市西一の沢町');
    expect(pick('栃木県宇都宮市自由ヶ丘', '栃木県宇都宮市自由ケ丘')).toBe('栃木県宇都宮市自由ケ丘');
    expect(pick('栃木県下都賀郡野木町友沼', '栃木県野木町友沼')).toBe('栃木県野木町友沼');
    expect(pick('栃木県宇都宮市花園町', '栃木県宇都宮市花園')).toBe('栃木県宇都宮市花園');
  });
  it('違う市町村や、町名の合わない場所には立てない', () => {
    expect(pick('栃木県上山町', '栃木県上三川', '栃木県上三川町')).toBeNull();
    expect(pick('栃木県宇都宮市北野町', '栃木県宇都宮市', '栃木県鹿沼市北野町')).toBeNull();
    expect(pick('栃木県宇都宮市', '栃木県宇都宮市')).toBe('栃木県宇都宮市');
    expect(pick('宇都宮市中央')).toBeNull();
  });
});
