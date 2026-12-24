import type { ReactNode } from 'react';
import { StaffFrame } from '@/components/staff';
import { ToastProvider } from '@/components/ui';

export default function Layout({ children }: { children: ReactNode }) {
  return <ToastProvider><StaffFrame>{children}</StaffFrame></ToastProvider>;
}
