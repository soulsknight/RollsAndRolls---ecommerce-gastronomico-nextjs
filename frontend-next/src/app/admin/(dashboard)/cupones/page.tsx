import type { Metadata } from 'next';
import { CouponsView } from '@/components/admin/CouponsView';

export const metadata: Metadata = {
  title: 'Cupones y Promociones',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminCouponsPage() {
  return <CouponsView />;
}
