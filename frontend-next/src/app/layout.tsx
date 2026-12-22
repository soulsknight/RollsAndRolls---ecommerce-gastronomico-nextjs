import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { Caveat, Inter, Permanent_Marker, Poppins } from 'next/font/google';
import localFont from 'next/font/local';
import { cookies, headers } from 'next/headers';
import { AppProviders } from '@/components/providers/AppProviders';
import { getDictionary, normalizeLocale } from '@/i18n';
import { getServerBootstrap } from '@/lib/tenant/bootstrap-server';
import { buildTenantThemeVars, type ThemeMode } from '@/lib/theme/brand-colors';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap'
});

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-poppins',
  display: 'swap'
});

const caveat = Caveat({
  subsets: ['latin'],
  weight: ['700'],
  variable: '--font-caveat',
  display: 'swap'
});

const permanentMarker = Permanent_Marker({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-marker',
  display: 'swap'
});

const gangOfThree = localFont({
  src: './fonts/go3v2.ttf',
  weight: '400',
  style: 'normal',
  variable: '--font-gang',
  display: 'swap'
});

export async function generateMetadata(): Promise<Metadata> {
  const [{ bootstrap }, incomingHeaders] = await Promise.all([getServerBootstrap(), headers()]);
  const brandName = bootstrap.tenant.name || 'RollsAndRolls';
  const faviconUrl = bootstrap.branding.faviconUrl || '/favicon.ico';
  const logoUrl = bootstrap.branding.logoUrl || '/assets/logo.png';
  const rawHost =
    incomingHeaders.get('x-tenant-host') ||
    incomingHeaders.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    incomingHeaders.get('host') ||
    'localhost:3000';
  const proto =
    incomingHeaders.get('x-forwarded-proto') || (rawHost.startsWith('localhost') ? 'http' : 'https');

  let metadataBase: URL;
  try {
    metadataBase = new URL(`${proto}://${rawHost}`);
  } catch {
    metadataBase = new URL('http://localhost:3000');
  }

  return {
    metadataBase,
    title: {
      default: `${brandName} | Delivery & Retiro`,
      template: `%s | ${brandName}`
    },
    description: `Pide online en ${brandName} con despacho a domicilio o retiro en local.`,
    icons: {
      icon: faviconUrl,
      shortcut: faviconUrl,
      apple: logoUrl
    },
    openGraph: {
      title: `${brandName} | Delivery & Retiro`,
      description: `Carta online, promos y seguimiento en tiempo real en ${brandName}.`,
      siteName: brandName,
      images: logoUrl ? [{ url: logoUrl }] : undefined,
      locale: bootstrap.i18n.defaultLocale || 'es',
      type: 'website'
    }
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [{ bootstrap, tenantStatus }, cookieStore] = await Promise.all([
    getServerBootstrap(),
    cookies()
  ]);

  const themeCookie = cookieStore.get('sushi1010_theme')?.value;
  const initialTheme: ThemeMode = themeCookie === 'dark' ? 'dark' : 'light';

  const localeCookie = cookieStore.get('sushi1010_locale')?.value;
  const initialLocale = normalizeLocale(localeCookie, bootstrap.i18n.defaultLocale || 'es');
  const dictionary = getDictionary(initialLocale);

  const themeVars = buildTenantThemeVars(
    bootstrap.branding.colors,
    initialTheme,
    bootstrap.branding.fontFamily
  );

  const fontVariables = `${inter.variable} ${poppins.variable} ${caveat.variable} ${permanentMarker.variable} ${gangOfThree.variable}`;
  const htmlClassName = initialTheme === 'dark' ? `${fontVariables} dark` : fontVariables;

  return (
    <html
      lang={initialLocale}
      data-theme={initialTheme}
      className={htmlClassName}
      style={themeVars as CSSProperties}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] antialiased">
        <a href="#main-content" className="skip-to-content-link">
          {dictionary.common.skipToContent}
        </a>
        {tenantStatus === 'SUSPENDED' ? (
          <main
            id="main-content"
            tabIndex={-1}
            className="flex min-h-screen flex-col items-center justify-center px-6 py-12 text-center outline-none"
          >
            <div className="max-w-md rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 shadow-sm">
              <h1 className="text-xl font-bold text-[var(--text-main)]">
                Servicio temporalmente suspendido
              </h1>
              <p className="mt-3 text-sm text-[var(--text-muted)]">
                Esta tienda no está disponible en este momento. Si eres administrador, contacta a soporte.
              </p>
            </div>
          </main>
        ) : (
          <AppProviders initialBootstrap={bootstrap} initialTheme={initialTheme} initialLocale={initialLocale}>
            <div id="main-content" tabIndex={-1} className="min-h-screen outline-none">
              {children}
            </div>
          </AppProviders>
        )}
      </body>
    </html>
  );
}
