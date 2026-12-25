import { emptyClient, emptyStaff, emptyVehicle } from '@/lib/defaults';
import type { Client, Period, Staff, Vehicle } from '@/lib/types';
import type { Kind } from './data';
import { HttpError } from './http';

const EMPTY = { staff: emptyStaff('', 0), clients: emptyClient('', 0), vehicles: emptyVehicle('') };

/** 送られた名簿の1件を確かめる。知らない項目は捨て、足りない項目は空で補う */
export function cleanEntity(kind: Kind, data: Staff | Client | Vehicle): Staff & Client & Vehicle {
  if (!Object.hasOwn(EMPTY, kind) || !data || typeof data.id !== 'string' || !data.id) throw new HttpError(400, '送られた内容を読めませんでした');
  const base = EMPTY[kind] as unknown as Record<string, unknown>;
  const given = data as unknown as Record<string, unknown>;
  const clean = Object.fromEntries(Object.keys(base).map((k) => [k, given[k] === undefined || (given[k] === null && base[k] !== null) ? base[k] : given[k]])) as unknown as Staff & Client & Vehicle;
  if (kind !== 'vehicles') {
    if (!clean.name.trim()) throw new HttpError(400, 'お名前を入れてください');
    clean.name = clean.name.trim();
    clean.leaves = clean.leaves.filter((l: Period) => l.from);
    if (clean.startDate && clean.endDate && clean.endDate < clean.startDate) throw new HttpError(400, `${clean.name}：終了日が開始日より前になっています`);
  }
  if (kind === 'staff' && !clean.short.trim()) clean.short = clean.name.split(/[\s　]/)[0];
  return clean;
}
