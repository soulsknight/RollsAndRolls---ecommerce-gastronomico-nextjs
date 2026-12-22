import type { Metadata } from 'next';
import { AnalyticsView } from '@/components/admin/AnalyticsView';

export const metadata: Metadata = {
  title: 'Analíticas y Auditoría',
  robots: {
    index: false,
    follow: false
  }
};

export default function AdminAnalyticsPage() {
  return <AnalyticsView />;
}
