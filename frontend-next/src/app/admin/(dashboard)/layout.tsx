import type { ReactNode } from 'react';
import { AdminProvider } from '@/components/admin/AdminContext';
import { AdminRouteGuard } from '@/components/admin/AdminRouteGuard';
import { AdminShell } from '@/components/admin/AdminShell';

export default function AdminDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <AdminRouteGuard>
      <AdminProvider>
        <AdminShell>{children}</AdminShell>
      </AdminProvider>
    </AdminRouteGuard>
  );
}
