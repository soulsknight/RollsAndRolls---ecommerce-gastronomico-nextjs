import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { FaqView } from '@/components/storefront/FaqView';
import { getDictionary, LOCALE_COOKIE_NAME, normalizeLocale } from '@/i18n';
import { getServerBootstrap } from '@/lib/tenant/bootstrap-server';

export async function generateMetadata(): Promise<Metadata> {
  const [{ bootstrap }, cookieStore] = await Promise.all([getServerBootstrap(), cookies()]);
  const locale = normalizeLocale(
    cookieStore.get(LOCALE_COOKIE_NAME)?.value,
    bootstrap.i18n.defaultLocale || 'es'
  );
  const dict = getDictionary(locale);

  return {
    title: dict.faq.title,
    description: dict.faq.subtitle
  };
}

export default function FaqPage() {
  return <FaqView />;
}
