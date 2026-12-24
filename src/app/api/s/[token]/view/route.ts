import { todayJst } from '@/lib/time';
import { api, isDate } from '@/server/http';
import { staffView } from '@/server/staff';

export const GET = api<{ params: Promise<{ token: string }> }>(async (req, { params }) => {
  const d = new URL(req.url).searchParams.get('d');
  return staffView((await params).token, isDate(d) ? d : todayJst());
});
