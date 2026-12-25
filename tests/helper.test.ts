import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLOW, GUIDES, HERE, MENU, TROUBLES, hereSteps, type FlowStep } from '@/lib/guide';
import { isStuck, type Mark } from '@/lib/stuck';

const src = ['src/app/admin', 'src/components/admin'].flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('Helper.tsx')).map((f) => readFileSync(`${d}/${f}`, 'utf8'))).join('\n');
const all = [...GUIDES.flatMap((g) => g.steps), ...Object.values(HERE).flat(), ...TROUBLES.map(([, s]) => s), ...(Object.keys(FLOW) as FlowStep[]).flatMap((k) => hereSteps('/admin', k)), ...hereSteps('/admin', null)];

describe('お助けキャラクター', () => {
  it('案内で指すボタンの言葉が、画面に実際にある', () => {
    for (const s of all) if (s.has) expect(src, s.has).toContain(s.has);
    for (const s of all) if (s.at) expect(MENU[s.at], s.at).toBeTruthy();
  });
  it('困っていそうなときだけ気づく', () => {
    const at = (kind: Mark['kind'], ...sec: number[]): Mark[] => sec.map((x) => ({ kind, t: x * 1000 }));
    expect(isStuck(at('undo', 1, 10, 20), 20_000)).toBe(true);
    expect(isStuck(at('undo', 1, 10, 90), 90_000)).toBe(false);
    expect(isStuck(at('error', 1, 60), 60_000)).toBe(true);
    expect(isStuck([...at('undo', 1, 2), ...at('error', 3), ...at('move', 4, 5)], 6000)).toBe(false);
  });
});
