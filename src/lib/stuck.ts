/** 手が止まっていそうかどうかの見分け。undo=元に戻す、error=うまくいかなかった知らせ、move=画面や手順の行き来、miss=何も起きない所を押した */
export type Sign = 'undo' | 'error' | 'move' | 'miss';
export interface Mark { t: number; kind: Sign }

const RULES: Record<Sign, [count: number, seconds: number]> = { undo: [3, 60], error: [2, 120], move: [6, 40], miss: [5, 12] };
export const REST_MIN = 10;

export const keep = (list: Mark[], now: number) => list.filter((m) => now - m.t <= 120_000);
export const isStuck = (list: Mark[], now: number) => (Object.keys(RULES) as Sign[]).some((k) => list.filter((m) => m.kind === k && now - m.t <= RULES[k][1] * 1000).length >= RULES[k][0]);
