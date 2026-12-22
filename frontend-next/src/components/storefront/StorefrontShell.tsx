'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { usePathname } from 'next/navigation';
import { Clock } from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { CookieBanner } from '@/components/shared/CookieBanner';
import { LegalPolicyModal } from '@/components/shared/LegalPolicyModal';
import { WhatsAppFab } from '@/components/shared/WhatsAppFab';
import { BranchSelectorModal } from './BranchSelectorModal';
import { CartDrawer } from './CartDrawer';
import { Footer } from './Footer';
import { MenuDrawer } from './MenuDrawer';
import { Navbar } from './Navbar';

export const OPEN_LEGAL_POLICIES_EVENT = 'sushi1010:open-legal-policies';

export function triggerOpenLegalPolicies(policyKey?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ policyKey?: string }>(OPEN_LEGAL_POLICIES_EVENT, {
        detail: policyKey ? { policyKey } : undefined
      })
    );
  }
}

interface StorefrontShellContextValue {
  openLegalPolicies: (policyKey?: string) => void;
  openMenu: () => void;
  closeMenu: () => void;
}

const StorefrontShellContext = createContext<StorefrontShellContextValue>({
  openLegalPolicies: (policyKey?: string) => triggerOpenLegalPolicies(policyKey),
  openMenu: () => {},
  closeMenu: () => {}
});

export function useStorefrontShell(): StorefrontShellContextValue {
  return useContext(StorefrontShellContext);
}

export function StorefrontShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { tenant, storeStatus, branches } = useBootstrap();
  const { selectedBranch, isBranchModalOpen, openBranchModal } = useBranchLocation();
  const { isCartOpen } = useCart();
  const { t } = useI18n();

  const [menuOpen, setMenuOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyKey, setPolicyKey] = useState<string | undefined>(undefined);
  const [cookieBannerVisible, setCookieBannerVisible] = useState(false);

  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const openLegalPolicies = useCallback((nextPolicyKey?: string) => {
    setPolicyKey(nextPolicyKey);
    setPolicyOpen(true);
  }, []);

  useEffect(() => {
    const handleOpenPolicies = (event: Event) => {
      const customEvent = event as CustomEvent<{ policyKey?: string } | undefined>;
      setPolicyKey(customEvent.detail?.policyKey);
      setPolicyOpen(true);
    };

    window.addEventListener(OPEN_LEGAL_POLICIES_EVENT, handleOpenPolicies);
    return () => window.removeEventListener(OPEN_LEGAL_POLICIES_EVENT, handleOpenPolicies);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const isBranchPaused = Boolean(selectedBranch && selectedBranch.isOpen === false);
  const isStoreClosed = storeStatus.isOpen === false;
  const showClosedBanner = isStoreClosed || isBranchPaused;

  const closedBannerText = useMemo(() => {
    if (!isStoreClosed && isBranchPaused && selectedBranch) {
      return `${t('nav.branchPausedPrefix')} ${t('nav.branchPausedMessage', {
        commune: selectedBranch.commune || selectedBranch.name
      })}`;
    }
    return `${t('nav.storeClosedPrefix')} ${
      storeStatus.reason?.trim() || t('nav.storeClosedDefaultReason')
    }`;
  }, [isBranchPaused, isStoreClosed, selectedBranch, storeStatus.reason, t]);

  const shellContextValue = useMemo<StorefrontShellContextValue>(
    () => ({ openLegalPolicies, openMenu, closeMenu }),
    [openLegalPolicies, openMenu, closeMenu]
  );

  const hideFab = menuOpen || isCartOpen || isBranchModalOpen || policyOpen;

  return (
    <StorefrontShellContext.Provider value={shellContextValue}>
      <div className="flex min-h-screen flex-col">
        {showClosedBanner && (
          <div
            id="store-closed-banner"
            role="status"
            aria-live="polite"
            className="flex items-center justify-center gap-2 bg-gradient-to-r from-[#991b1b] to-[var(--color-primary)] px-3.5 py-2 text-center text-xs font-semibold text-white sm:text-sm"
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{closedBannerText}</span>
          </div>
        )}

        <Navbar onOpenMenu={openMenu} />

        <MenuDrawer isOpen={menuOpen} onClose={closeMenu} />

        <div className="flex flex-1 flex-col">{children}</div>

        <Footer onOpenPolicies={openLegalPolicies} />

        <BranchSelectorModal />
        <CartDrawer />

        <LegalPolicyModal
          isOpen={policyOpen}
          onClose={() => setPolicyOpen(false)}
          initialPolicyKey={policyKey}
        />

        <CookieBanner onOpenChange={setCookieBannerVisible} />

        <WhatsAppFab
          branch={selectedBranch || (branches.length === 1 ? branches[0] ?? null : null)}
          tenantName={tenant.name}
          onRequestBranchPicker={openBranchModal}
          hidden={hideFab}
          elevated={cookieBannerVisible}
        />
      </div>
    </StorefrontShellContext.Provider>
  );
}
