import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { ContactView } from '@/components/storefront/ContactView';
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
    title: dict.contact.title,
    description: dict.contact.subtitle
  };
}

export default function ContactoPage() {
  return <ContactView />;
}
