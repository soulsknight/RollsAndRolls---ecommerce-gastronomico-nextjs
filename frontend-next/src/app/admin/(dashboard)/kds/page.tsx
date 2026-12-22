import type { Metadata } from 'next';
import { KdsView } from '@/components/admin/KdsView';

export const metadata: Metadata = {
  title: 'Cocina KDS',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminKdsPage() {
  return <KdsView />;
}
