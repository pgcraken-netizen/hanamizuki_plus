import type { Client, Staff, Vehicle } from '@/lib/types';
import { requireAdmin } from '@/server/auth';
import { savePins, saveEntity, type Kind } from '@/server/data';
import { cleanEntity } from '@/server/entity';
import { HttpError, api, body } from '@/server/http';

export const maxDuration = 30;

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const { kind, data } = await body<{ kind: Kind; data: Staff | Client | Vehicle }>(req);
  return { months: await saveEntity(kind, cleanEntity(kind, data), admin.name) };
});

export const PUT = api(async (req) => {
  await requireAdmin();
  const { pins, homes = [] } = await body<Record<'pins' | 'homes', { id: string; lat: number; lng: number; address?: string }[]>>(req);
  if (!Array.isArray(pins) || !Array.isArray(homes) || [...pins, ...homes].some((p) => typeof p.id !== 'string' || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || (p.address !== undefined && typeof p.address !== 'string'))) throw new HttpError(400, '地図の場所を読めませんでした');
  await savePins(pins, homes);
});
