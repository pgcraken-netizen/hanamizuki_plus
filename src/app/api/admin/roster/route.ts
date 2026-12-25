import { requireAdmin } from '@/server/auth';
import { saveRoster, type Batch } from '@/server/data';
import { cleanEntity } from '@/server/entity';
import { HttpError, api, body } from '@/server/http';

export const maxDuration = 60;

export const POST = api(async (req) => {
  const admin = await requireAdmin();
  const b = await body<Batch>(req);
  const lists = [b.staff, b.clients, b.vehicles];
  if (lists.some((l) => !Array.isArray(l) || l.length > 1000) || !lists.some((l) => l.length)) throw new HttpError(400, '入れる方を選んでください');
  return { months: await saveRoster({ staff: b.staff.map((x) => cleanEntity('staff', x)), clients: b.clients.map((x) => cleanEntity('clients', x)), vehicles: b.vehicles.map((x) => cleanEntity('vehicles', x)) }, admin.name) };
});
