import type { Metadata } from 'next';
import { KanbanView } from '@/components/admin/KanbanView';

export const metadata: Metadata = {
  title: 'Kanban Pedidos en Vivo',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminKanbanPage() {
  return <KanbanView />;
}
