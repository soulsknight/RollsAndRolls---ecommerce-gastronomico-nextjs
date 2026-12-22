'use client';

import type { ReactNode } from 'react';
import type { ThemeMode } from '@/lib/theme/brand-colors';
import type { StoreBootstrapPayload, SupportedLocale } from '@/types/api';
import { AuthProvider } from './AuthProvider';
import { BootstrapProvider } from './BootstrapProvider';
import { BranchLocationProvider } from './BranchLocationProvider';
import { CartProvider } from './CartProvider';
import { I18nProvider } from './I18nProvider';
import { ThemeProvider } from './ThemeProvider';
import { ToastProvider } from './ToastProvider';

export function AppProviders({
  initialBootstrap,
  initialTheme = 'light',
  initialLocale,
  children
}: {
  initialBootstrap: StoreBootstrapPayload;
  initialTheme?: ThemeMode;
  initialLocale?: SupportedLocale;
  children: ReactNode;
}) {
  return (
    <BootstrapProvider initialBootstrap={initialBootstrap}>
      <ThemeProvider initialTheme={initialTheme}>
        <I18nProvider initialLocale={initialLocale}>
          <ToastProvider>
            <AuthProvider>
              <BranchLocationProvider>
                <CartProvider>{children}</CartProvider>
              </BranchLocationProvider>
            </AuthProvider>
          </ToastProvider>
        </I18nProvider>
      </ThemeProvider>
    </BootstrapProvider>
  );
}
