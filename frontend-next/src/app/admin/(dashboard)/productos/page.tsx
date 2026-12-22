import type { Metadata } from 'next';
import { ProductsView } from '@/components/admin/ProductsView';

export const metadata: Metadata = {
  title: 'Gestión de Productos y Modificadores',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminProductsPage() {
  return <ProductsView />;
}
