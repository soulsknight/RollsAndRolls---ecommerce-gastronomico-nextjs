import type { Metadata } from 'next';
import { ManualPosView } from '@/components/admin/ManualPosView';

export const metadata: Metadata = {
  title: 'POS Ventas Manuales',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminManualPosPage() {
  return <ManualPosView />;
}
