import { describe, expect, it } from 'vitest';
import { emptyClient, emptyDoc, emptyRecord, emptyStaff } from '@/lib/defaults';
import { buildOverview, ranking, straightKm, totalOf } from '@/lib/overview';
import type { MonthDoc, Visit } from '@/lib/types';

const st = (id: string, n: number) => ({ ...emptyStaff(id, n), name: id, short: id });
const cl = (id: string, lat: number | null, lng: number | null) => ({ ...emptyClient(id, 0), name: id, lat, lng });
const v = (id: string, date: string, staffId: string, clientId: string, start: number): Visit => ({ id, date, start, end: start + 60, kind: 'visit', staffId, clientId });
const plan = (...d: string[]) => Object.fromEntries(d.map((x) => [x, { plan: '○' }]));
const feb: MonthDoc = {
  ...emptyDoc('2026-02'),
  visits: [v('1', '2026-02-02', 'A', 'x', 540), v('2', '2026-02-02', 'A', 'y', 660), v('3', '2026-02-02', 'A', 'z', 780), v('4', '2026-02-03', 'A', 'x', 540), v('5', '2026-02-02', 'B', 'x', 540)],
  roster: { A: plan('2026-02-02', '2026-02-03'), B: plan('2026-02-02', '2026-02-03') },
  compat: { x: { ok: { B: 'ok' }, memo: '', at: '', by: '' } },
};
const o = buildOverview({
  months: ['2026-01', '2026-02'], docs: { '2026-01': { ...emptyDoc('2026-01'), prep: true }, '2026-02': feb }, staff: [st('A', 0), st('B', 1), st('事務', 2)],
  clients: [cl('x', 36.5, 139.8), cl('y', 36.6, 139.8), cl('z', null, null)], busyCount: 3, today: '2026-02-03',
  records: [{ staffId: 'A', date: '2026-02-02', data: { ...emptyRecord(), meterStart: '100', meterEnd: '130', diff: 'changed' }, updatedAt: '', updatedBy: '' }],
});

describe('全体を見る', () => {
  it('件数・時間・出勤日・距離・記録を職員ごとに数える', () => {
    expect(straightKm({ lat: 36.5, lng: 139.8 }, { lat: 36.6, lng: 139.8 })).toBeCloseTo(11.12, 1);
    expect(o.work['2026-02'].A).toEqual({ visits: 4, minutes: 240, days: 2, busy: 1, km: 11.1, carKm: 30, carDays: 1, due: 1, recorded: 1, changed: 1 });
    expect(o.work['2026-02'].B).toMatchObject({ visits: 1, days: 2, km: 0, carDays: 0, due: 1, recorded: 0 });
    expect(o).toMatchObject({ made: ['2026-02'], noPlace: 1, people: [{ id: 'A' }, { id: 'B' }] });
    expect(o.longDays).toEqual([{ staffId: 'A', date: '2026-02-02', km: 11.1, stops: ['x', 'y'] }]);
  });
  it('多い順にならべ、平均を出す。作っていない月とはくらべない', () => {
    expect(ranking(o, '2026-02', 'visits', false)).toMatchObject({ avg: 2.5, rows: [{ id: 'A', value: 4, before: null }, { id: 'B', value: 1 }] });
    expect(ranking(o, '2026-02', 'visits', true).rows.map((r) => r.value)).toEqual([2, 0.5]);
    expect(ranking(o, '2026-02', 'carKm', false).rows).toHaveLength(1);
    expect(totalOf(o, '2026-02', 'minutes')).toBe(5);
  });
  it('同じ職種で差が大きいとき、移す件数と相性 ○ の人数を出す', () => {
    // 4件と1件を同じ2日ずつで割るので、1.5 → 2件
    expect(o.hints).toEqual([{ from: 'A', to: 'B', fromRate: 2, toRate: 0.5, move: 2, shared: 1 }]);
  });
});
