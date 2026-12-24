import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { NoDatabase } from '@/components/NoDatabase';
import { hasAdmin } from '@/server/auth';
import { databaseUrl } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!databaseUrl()) return <NoDatabase />;
  let ready: boolean;
  try {
    ready = await hasAdmin();
  } catch (e) {
    console.error(e);
    return <NoDatabase error />;
  }
  if (!ready) redirect('/setup');
  return <AuthForm mode="login" />;
}
