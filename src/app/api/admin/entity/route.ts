import { emptyClient, emptyStaff, emptyVehicle } from '@/lib/defaults';
import type { Client, Period, Staff, Vehicle } from '@/lib/types';
import { requireAdmin } from '@/server/auth';
import { savePins, saveEntity, type Kind } from '@/server/data';
import { HttpError, api, body } from '@/server/http';

export const maxDuration = 30;

const EMPTY = { staff: emptyStaff('', 0), clients: emptyClient('', 0), vehicles: emptyVehicle('') };

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { kind, data } = await body<{ kind: Kind; data: Staff | Client | Vehicle }>(req);
  if (!(kind in EMPTY) || !data || typeof data.id !== 'string' || !data.id) throw new HttpError(400, '送られた内容を読めませんでした');
  // 知らない項目は捨て、足りない項目は空で補う
  const base = EMPTY[kind] as unknown as Record<string, unknown>;
  const given = data as unknown as Record<string, unknown>;
  const clean = Object.fromEntries(Object.keys(base).map((k) => [k, given[k] === undefined || (given[k] === null && base[k] !== null) ? base[k] : given[k]])) as unknown as Staff & Client & Vehicle;
  if (kind !== 'vehicles') {
    if (!clean.name.trim()) throw new HttpError(400, 'お名前を入れてください');
    clean.name = clean.name.trim();
    clean.leaves = clean.leaves.filter((l: Period) => l.from);
    if (clean.startDate && clean.endDate && clean.endDate < clean.startDate) throw new HttpError(400, '終了日が開始日より前になっています');
  }
  if (kind === 'staff' && !clean.short.trim()) clean.short = clean.name.split(/[\s　]/)[0];
  return { months: await saveEntity(kind, clean, admin.name) };
});

export const PUT = api(async (req) => {
  await requireAdmin();
  const { pins } = await body<{ pins: { id: string; lat: number; lng: number }[] }>(req);
  if (!Array.isArray(pins) || pins.some((p) => typeof p.id !== 'string' || !Number.isFinite(p.lat) || !Number.isFinite(p.lng))) throw new HttpError(400, '地図の場所を読めませんでした');
  await savePins(pins);
});
