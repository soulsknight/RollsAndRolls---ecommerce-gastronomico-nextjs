'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Headphones,
  HelpCircle,
  LogOut,
  Moon,
  Receipt,
  RotateCcw,
  Search,
  Store,
  Sun,
  User,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useToast } from '@/components/providers/ToastProvider';
import {
  buildWhatsAppConsultHref,
  InstagramIcon,
  WhatsAppIcon
} from '@/components/shared/BrandIcons';
import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n';
import type { CategoryDto } from '@/types/api';

export interface MenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

const SOCIAL_LINKS = [
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/sushirollsandrolls?bqrl=bGt4ZmxkbThzaDBm'
  }
] as const;

const LOCALE_NAMES: Record<SupportedLocale, string> = {
  es: 'Español',
  en: 'English',
  pt: 'Português',
  ht: 'Kreyòl Ayisyen'
};

export function MenuDrawer({ isOpen, onClose }: MenuDrawerProps) {
  const pathname = usePathname();
  const router = useRouter();
  const titleId = useId();
  const { tenant, branding, branches } = useBootstrap();
  const { user, authenticated, logout } = useAuth();
  const { catalogProducts, isCatalogLoaded, ensureCatalogLoaded } = useCart();
  const { selectedBranchId, selectedBranch, openBranchModal } = useBranchLocation();
  const whatsappConsultHref = buildWhatsAppConsultHref(
    selectedBranch || (branches.length === 1 ? branches[0] : null),
    tenant.name
  );
  const { locale, setLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  // Acordeón "La Carta" colapsado por defecto para evitar sobrecarga visual y scroll forzado
  const [cartaOpen, setCartaOpen] = useState(false);
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);
  const [logoSrc, setLogoSrc] = useState(branding.logoUrl || '/assets/logo.png');
  const drawerRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      const rafId = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !isCatalogLoaded) {
      void ensureCatalogLoaded(selectedBranchId);
    }
  }, [ensureCatalogLoaded, isCatalogLoaded, isOpen, selectedBranchId]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 40);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      const fallbackTrigger = document.getElementById('btn-open-menu');
      if (lastFocusedRef.current && document.body.contains(lastFocusedRef.current)) {
        lastFocusedRef.current.focus();
      } else {
        fallbackTrigger?.focus();
      }
    };
  }, [isOpen, onClose]);

  const categories = useMemo<CategoryDto[]>(() => {
    const map = new Map<string, CategoryDto>();
    for (const product of catalogProducts) {
      if (product.category && !map.has(product.category.id)) {
        map.set(product.category.id, product.category);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [catalogProducts]);

  const scrollToElementId = (targetIds: string[], fallbackHash: string) => {
    onClose();
    if (pathname !== '/') {
      router.push(`/${fallbackHash}`);
      return;
    }

    window.setTimeout(() => {
      for (const id of targetIds) {
        const el = document.getElementById(id);
        if (el) {
          if (id === 'catalog-search-input' && el instanceof HTMLInputElement) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
            return;
          }
          const offsetRaw = getComputedStyle(document.documentElement)
            .getPropertyValue('--sticky-scroll-offset')
            .trim();
          const offset = Number.parseInt(offsetRaw, 10) || 148;
          const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset);
          window.scrollTo({ top, behavior: 'smooth' });
          return;
        }
      }
      window.location.hash = fallbackHash;
    }, 60);
  };

  const handleLogout = async () => {
    await logout();
    onClose();
    showToast(t('nav.logoutSuccess'), 'info');
  };

  if (!rendered) {
    return null;
  }

  const isDark = theme === 'dark';
  const userInitial = authenticated && user?.firstName ? user.firstName.charAt(0).toUpperCase() : null;

  return (
    <div className="fixed inset-0 z-[70]">
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity duration-200 ease-out motion-reduce:transition-none ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`fixed inset-y-0 left-0 z-[75] flex h-dvh w-[min(86vw,320px)] max-w-full flex-col border-r border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)] transition-transform duration-200 ease-out motion-reduce:transition-none ${
          visible ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => {
                if (logoSrc !== '/assets/logo.png') {
                  setLogoSrc('/assets/logo.png');
                }
              }}
              className="h-9 w-9 shrink-0 rounded-full object-contain"
            />
            <h2 id={titleId} className="truncate font-[var(--font-heading)] text-sm font-extrabold tracking-tight">
              {tenant.name}
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('nav.closeMenu')}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-text)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
          {/* Compact Account Row */}
          <Link
            href="/perfil"
            onClick={onClose}
            className="group flex min-h-[56px] items-center gap-3 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]/70 px-3 py-2.5 transition-colors hover:bg-[var(--bg-elevated)]"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-xs font-bold text-[var(--color-primary-foreground)]">
              {userInitial ? (
                <span aria-hidden="true">{userInitial}</span>
              ) : (
                <User className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[var(--text-main)]">
                {authenticated && user
                  ? t('nav.greetingUser', { name: user.firstName })
                  : t('nav.profileTitle')}
              </p>
              <p className="truncate text-xs text-[var(--text-muted)]">
                {authenticated && user ? user.email : t('nav.profileSubtitle')}
              </p>
            </div>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </Link>

          {/* Navigation Sections */}
          <nav aria-labelledby={titleId} className="space-y-5">
            {/* Section 1: Explore */}
            <div className="space-y-1">
              <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('nav.sectionExplore')}
              </p>

              {/* Collapsible Carta Accordion */}
              <div>
                <button
                  type="button"
                  aria-expanded={cartaOpen}
                  onClick={() => setCartaOpen((prev) => !prev)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-md)] px-2.5 text-left text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex items-center gap-2.5">
                    <UtensilsCrossed
                      className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                      aria-hidden="true"
                    />
                    <span>{t('nav.menuCatalog')}</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 motion-reduce:transition-none ${
                      cartaOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {cartaOpen && (
                  <div className="mt-1 ml-4 space-y-0.5 border-l border-[var(--border-color)] pl-2.5">
                    <button
                      type="button"
                      onClick={() => scrollToElementId(['catalog-search-input', 'search'], '#search')}
                      className="flex min-h-[40px] w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-left text-xs font-semibold text-[var(--color-primary-text)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('nav.searchRoll')}</span>
                    </button>

                    {categories.length > 0 ? (
                      categories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() =>
                            scrollToElementId([`cat-${cat.slug}`, cat.slug], `#cat-${cat.slug}`)
                          }
                          className="flex min-h-[40px] w-full items-center rounded-[var(--radius-sm)] px-2 text-left text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
                        >
                          <span className="truncate">{cat.name}</span>
                        </button>
                      ))
                    ) : (
                      <Link
                        href="/#carta"
                        onClick={onClose}
                        className="flex min-h-[40px] w-full items-center rounded-[var(--radius-sm)] px-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
                      >
                        {t('nav.allMenu')}
                      </Link>
                    )}
                  </div>
                )}
              </div>

              <Link
                href="/pedidos"
                onClick={onClose}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-sm font-semibold transition-colors ${
                  pathname === '/pedidos'
                    ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                    : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <Receipt className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.myOrders')}</span>
              </Link>

              {authenticated && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    router.push('/pedidos?tab=history');
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-left text-sm font-medium text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <RotateCcw className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>{t('nav.repeatOrders')}</span>
                </button>
              )}

              <Link
                href="/locales"
                onClick={onClose}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-sm font-semibold transition-colors ${
                  pathname === '/locales'
                    ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                    : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.ourBranches')}</span>
              </Link>
            </div>

            {/* Section 2: Help */}
            <div className="space-y-1">
              <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('nav.sectionHelp')}
              </p>

              {[
                { href: '/faq', label: t('nav.faq'), Icon: HelpCircle },
                { href: '/contacto', label: t('nav.contactUs'), Icon: Headphones }
              ].map(({ href, label, Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onClose}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-md)] px-2.5 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[var(--color-primary)]/12 font-semibold text-[var(--color-primary-text)]'
                        : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>

            {/* Section 3: Preferences (Theme + Language) */}
            <div className="space-y-2">
              <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('nav.sectionPreferences')}
              </p>

              {/* Theme Toggle Row */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? t('nav.themeToLight') : t('nav.themeToDark')}
                aria-pressed={isDark}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-md)] px-2.5 text-sm font-medium text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-2.5">
                  {isDark ? (
                    <Sun className="h-4 w-4 shrink-0 text-[var(--color-accent-text)]" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                  <span>{isDark ? t('nav.themeDark') : t('nav.themeLight')}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    isDark ? 'bg-[var(--color-primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ${
                      isDark ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </span>
              </button>

              {/* Segmented Language Selector */}
              <div className="space-y-1.5 px-2.5 pt-0.5">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
                  <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('nav.languageShort')}</span>
                </div>
                <div
                  role="group"
                  aria-label={t('nav.languageLabel')}
                  className="grid grid-cols-4 gap-1 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-1"
                >
                  {SUPPORTED_LOCALES.map((code) => {
                    const selected = code === locale;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={selected}
                        aria-label={LOCALE_NAMES[code]}
                        title={LOCALE_NAMES[code]}
                        onClick={() => setLocale(code)}
                        className={`inline-flex min-h-[36px] items-center justify-center rounded-[var(--radius-sm)] text-xs font-bold uppercase transition-colors ${
                          selected
                            ? 'bg-[var(--bg-surface)] text-[var(--color-primary-text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </nav>
        </div>

        {/* Compact Drawer Footer */}
        <div className="border-t border-[var(--border-color)] px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            {authenticated ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] px-2.5 text-xs font-semibold text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger-bg)]"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.logout')}</span>
              </button>
            ) : (
              <span className="px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
                {t('nav.followSocials')}
              </span>
            )}

            <div className="flex items-center gap-3">
              {SOCIAL_LINKS.map((social) => (
                <a
                  key={social.label}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[#D62976] dark:hover:text-[#F56091]"
                >
                  <InstagramIcon variant="brand" className="h-4 w-4 shrink-0" />
                  <span>{social.label}</span>
                </a>
              ))}

              {whatsappConsultHref ? (
                <a
                  href={whatsappConsultHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('locales.whatsappBranch')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[#15803D] dark:hover:text-[#25D366]"
                >
                  <WhatsAppIcon variant="brand" className="h-4 w-4 shrink-0" />
                  <span>WhatsApp</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openBranchModal();
                  }}
                  aria-label={t('locales.whatsappBranch')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[#15803D] dark:hover:text-[#25D366]"
                >
                  <WhatsAppIcon variant="brand" className="h-4 w-4 shrink-0" />
                  <span>WhatsApp</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
