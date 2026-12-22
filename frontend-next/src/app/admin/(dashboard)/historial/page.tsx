import type { Metadata } from 'next';
import { HistoryView } from '@/components/admin/HistoryView';

export const metadata: Metadata = {
  title: 'Historial de Pedidos',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminHistorialPage() {
  return <HistoryView />;
}
