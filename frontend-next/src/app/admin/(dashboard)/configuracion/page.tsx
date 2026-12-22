import type { Metadata } from 'next';
import { SettingsView } from '@/components/admin/SettingsView';

export const metadata: Metadata = {
  title: 'Configuración e Integraciones',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminSettingsPage() {
  return <SettingsView />;
}
