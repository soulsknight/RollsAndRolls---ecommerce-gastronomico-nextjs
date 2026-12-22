'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  Clock,
  Download,
  ExternalLink,
  HelpCircle,
  Home,
  Loader2,
  LocateFixed,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  User,
  UserCheck,
  X
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation, type SavedDeliveryLocation } from '@/components/providers/BranchLocationProvider';
import { useCart } from '@/components/providers/CartProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { TurnstileWidget } from '@/components/shared/TurnstileWidget';
import { triggerOpenLegalPolicies } from '@/components/storefront/StorefrontShell';
import { authApi } from '@/lib/api/auth';
import { ApiClientError } from '@/lib/api/client';
import { ordersApi } from '@/lib/api/orders';
import { usersApi } from '@/lib/api/users';
import {
  extractChileanLocalPhone,
  formatChileanFullPhone,
  formatChileanRutDisplay,
  isValidChileanLocalPhone,
  isValidChileanRut
} from '@/lib/chilean-validators';
import {
  fetchAddressSuggestions,
  loadGoogleMapsApi,
  mergePinAddressPreservingManualNumber,
  parseStreetAndHouseNumber,
  requestBrowserGeolocation,
  resolveGooglePlaceDetails,
  reverseGeocodeCoords,
  type AddressSuggestion
} from '@/lib/google-maps';
import { getGuestOrderIdsParam, getGuestToken } from '@/lib/guest-orders';
import { getDefaultAdminRoute } from '@/lib/rbac';
import type { AddressDto, CaptchaConfigResponse, CouponDto, UserProfileResponse } from '@/types/api';

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] || '';
  const lastName = parts.slice(1).join(' ');
  return { firstName, lastName };
}

function addressToSavedLocation(addr: AddressDto): SavedDeliveryLocation {
  return {
    streetAndNumber: addr.streetAndNumber,
    apartmentOrFloor: addr.apartmentOrFloor || undefined,
    label: addr.label || 'Casa',
    deliveryNotes: addr.deliveryNotes || undefined,
    lat: addr.lat,
    lng: addr.lng
  };
}

function GoogleMarkIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28a12 12 0 0 0 0 10.76l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

interface HelpHintButtonProps {
  text: string;
  ariaLabel: string;
}

function HelpHintButton({ text, ariaLabel }: HelpHintButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="inline-flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={ariaLabel}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <p className="mt-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {text}
        </p>
      )}
    </div>
  );
}

interface AddressAutocompleteFieldProps {
  value: string;
  coords: { lat: number | null; lng: number | null };
  googleMapsPublicKey: string | null;
  required?: boolean;
  onChange: (nextStreet: string, nextCoords: { lat: number | null; lng: number | null }) => void;
}

function AddressAutocompleteField({
  value,
  coords,
  googleMapsPublicKey,
  required = true,
  onChange
}: AddressAutocompleteFieldProps) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const inputId = useId();
  const listboxId = useId();

  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warning' | 'error'; message: string } | null>(
    null
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<number | null>(null);
  const suggestSeqRef = useRef(0);
  const sessionTokenRef = useRef<unknown>(null);
  const resolvedStreetBaseRef = useRef<string>('');
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    void loadGoogleMapsApi(googleMapsPublicKey).then((maps) => {
      if (maps?.places?.AutocompleteSessionToken && !sessionTokenRef.current) {
        sessionTokenRef.current = new maps.places.AutocompleteSessionToken();
      }
    });

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [googleMapsPublicKey]);

  const handleStreetChange = (nextValue: string) => {
    const parsed = parseStreetAndHouseNumber(nextValue);
    const keepCoords =
      coords.lat != null &&
      coords.lng != null &&
      resolvedStreetBaseRef.current &&
      parsed.street.toLowerCase() === resolvedStreetBaseRef.current.toLowerCase();

    onChange(nextValue, keepCoords ? coords : { lat: null, lng: null });

    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }

    const trimmed = nextValue.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceRef.current = window.setTimeout(() => {
      const seq = ++suggestSeqRef.current;
      void fetchAddressSuggestions(trimmed, sessionTokenRef.current).then((items) => {
        if (seq !== suggestSeqRef.current) {
          return;
        }
        setSuggestions(items);
        setIsSearching(false);
      });
    }, 260);
  };

  const handleSelectSuggestion = async (suggestion: AddressSuggestion) => {
    setSuggestions([]);
    setIsSearching(false);

    let nextStreet = suggestion.label;
    let nextLat = suggestion.lat ?? null;
    let nextLng = suggestion.lng ?? null;

    if (suggestion.source === 'google' && suggestion.placePrediction) {
      const resolved = await resolveGooglePlaceDetails(suggestion.placePrediction);
      if (resolved) {
        nextStreet = resolved.streetAndNumber || suggestion.label;
        nextLat = resolved.lat;
        nextLng = resolved.lng;
      }
      if (window.google?.maps?.places?.AutocompleteSessionToken) {
        sessionTokenRef.current = new window.google.maps.places.AutocompleteSessionToken();
      }
    }

    const parsed = parseStreetAndHouseNumber(nextStreet);
    resolvedStreetBaseRef.current = parsed.street;
    onChange(nextStreet, { lat: nextLat, lng: nextLng });

    if (!parsed.houseNumber) {
      setFeedback({ tone: 'warning', message: t('branchModal.missingStreetNumberWarning') });
      inputRef.current?.focus();
    } else {
      setFeedback({ tone: 'ok', message: t('branchModal.addressSelectedSuccess') });
    }
  };

  const handleDetectGps = async () => {
    setIsDetectingGps(true);
    setFeedback(null);

    try {
      const gpsCoords = await requestBrowserGeolocation();
      const geo = await reverseGeocodeCoords(gpsCoords.lat, gpsCoords.lng, googleMapsPublicKey);
      const merged = mergePinAddressPreservingManualNumber(geo.streetAndNumber, latestValueRef.current);
      const parsed = parseStreetAndHouseNumber(merged);
      resolvedStreetBaseRef.current = parsed.street;
      onChange(merged, { lat: gpsCoords.lat, lng: gpsCoords.lng });

      if (!parsed.houseNumber) {
        setFeedback({ tone: 'warning', message: t('branchModal.missingStreetNumberWarning') });
      } else {
        setFeedback({ tone: 'ok', message: t('branchModal.addressSelectedSuccess') });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      let translated = t('branchModal.gpsDenied');
      if (msg === 'GEOLOCATION_UNSUPPORTED') {
        translated = t('branchModal.gpsUnsupported');
      } else if (/timeout/i.test(msg)) {
        translated = t('branchModal.gpsTimeout');
      }
      setFeedback({ tone: 'error', message: translated });
      showToast(translated, 'error');
    } finally {
      setIsDetectingGps(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-semibold text-[var(--text-main)]">
          {t('branchModal.searchAddressLabel')}{' '}
          {required && <span className="text-[var(--color-primary-text)]">*</span>}
        </label>

        <button
          type="button"
          onClick={() => void handleDetectGps()}
          disabled={isDetectingGps}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
        >
          {isDetectingGps ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
          )}
          <span>{isDetectingGps ? t('branchModal.detectingGps') : t('profile.detectGps')}</span>
        </button>
      </div>

      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={listboxId}
          aria-autocomplete="list"
          autoComplete="off"
          required={required}
          value={value}
          onChange={(e) => handleStreetChange(e.target.value)}
          placeholder={t('branchModal.searchAddressPlaceholder')}
          className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 pr-9 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
        />

        {isSearching && (
          <Loader2
            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--text-muted)]"
            aria-hidden="true"
          />
        )}

        {suggestions.length > 0 && (
          <ul
            id={listboxId}
            role="listbox"
            className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-1 shadow-[var(--shadow-lg)]"
          >
            {suggestions.map((item) => (
              <li key={item.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(item)}
                  className="flex min-h-[44px] w-full items-start gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm transition hover:bg-[var(--bg-elevated)]"
                >
                  <MapPin
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-[var(--text-main)]">{item.label}</span>
                    {item.secondaryText && (
                      <span className="block truncate text-xs text-[var(--text-muted)]">
                        {item.secondaryText}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {feedback && (
        <p
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'text-[var(--color-success)]'
              : feedback.tone === 'warning'
                ? 'text-[var(--color-warning)]'
                : 'text-[var(--color-danger)]'
          }`}
        >
          {feedback.message}
        </p>
      )}
    </div>
  );
}

export function ProfileView() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    user: authUser,
    authenticated,
    isLoading: isAuthLoading,
    hasOperationalRole,
    refreshSession,
    logout,
    setUserState
  } = useAuth();
  const { branding, enabledModules, googleMapsPublicKey } = useBootstrap();
  const { selectedBranchId, deliveryLocation, saveDeliveryLocation } = useBranchLocation();
  const { replaceItems, openCart } = useCart();
  const { t, formatCurrency, formatDate } = useI18n();
  const { theme } = useTheme();
  const { showToast } = useToast();

  // Stable IDs for form labels
  const regFirstNameId = useId();
  const regLastNameId = useId();
  const regEmailId = useId();
  const regPasswordId = useId();
  const regMarketingId = useId();
  const loginEmailId = useId();
  const loginPasswordId = useId();
  const obFullNameId = useId();
  const obPhoneId = useId();
  const obAptId = useId();
  const obLabelId = useId();
  const obNotesId = useId();
  const profFullNameId = useId();
  const profGenderId = useId();
  const profBirthDateId = useId();
  const profEmailId = useId();
  const profPhoneId = useId();
  const profRutId = useId();
  const newAddrAptId = useId();
  const newAddrLabelId = useId();
  const newAddrNotesId = useId();
  const couponCodeId = useId();
  const marketingSwitchId = useId();
  const deleteModalTitleId = useId();
  const deletePhraseId = useId();

  // Core state
  const [logoSrcFailed, setLogoSrcFailed] = useState(false);
  const [captchaConfig, setCaptchaConfig] = useState<CaptchaConfigResponse>({
    enabled: false,
    siteKey: ''
  });
  const [profileData, setProfileData] = useState<UserProfileResponse | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);

  // Guest auth state
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regMarketingOptIn, setRegMarketingOptIn] = useState(false);
  const [regTurnstileToken, setRegTurnstileToken] = useState('');
  const [regTurnstileResetKey, setRegTurnstileResetKey] = useState(0);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginRequiresCaptcha, setLoginRequiresCaptcha] = useState(false);
  const [loginTurnstileToken, setLoginTurnstileToken] = useState('');
  const [loginTurnstileResetKey, setLoginTurnstileResetKey] = useState(0);
  const [loginLockedMessage, setLoginLockedMessage] = useState<string | null>(null);

  // Onboarding state
  const [obFullName, setObFullName] = useState('');
  const [obPhone, setObPhone] = useState('');
  const [obStreet, setObStreet] = useState('');
  const [obCoords, setObCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null
  });
  const [obApt, setObApt] = useState('');
  const [obLabel, setObLabel] = useState('Casa');
  const [obNotes, setObNotes] = useState('');
  const [isSavingOnboarding, setIsSavingOnboarding] = useState(false);

  // Profile edit state
  const [profFullName, setProfFullName] = useState('');
  const [profGender, setProfGender] = useState('');
  const [profBirthDate, setProfBirthDate] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profRut, setProfRut] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isResendingVerification, setIsResendingVerification] = useState(false);
  const [isRepeatingOrder, setIsRepeatingOrder] = useState(false);

  // Addresses CRUD state
  const [isAddAddressOpen, setIsAddAddressOpen] = useState(false);
  const [newAddrStreet, setNewAddrStreet] = useState('');
  const [newAddrCoords, setNewAddrCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: null,
    lng: null
  });
  const [newAddrApt, setNewAddrApt] = useState('');
  const [newAddrLabel, setNewAddrLabel] = useState('Casa');
  const [newAddrNotes, setNewAddrNotes] = useState('');
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [busyAddressId, setBusyAddressId] = useState<string | null>(null);

  // Coupons state
  const [couponInput, setCouponInput] = useState('');
  const [isRedeemingCoupon, setIsRedeemingCoupon] = useState(false);
  const [couponAlert, setCouponAlert] = useState<string | null>(null);

  // ARSOP Privacy state
  const [isUpdatingMarketing, setIsUpdatingMarketing] = useState(false);
  const [isExportingData, setIsExportingData] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteConfirmPhrase, setDeleteConfirmPhrase] = useState('');
  const [deletePhraseError, setDeletePhraseError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  // Refs
  const handledQueryRef = useRef<string | null>(null);
  const captchaFetchedRef = useRef(false);
  const deliveryLocationRef = useRef(deliveryLocation);
  deliveryLocationRef.current = deliveryLocation;

  const obPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const profPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const couponInputRef = useRef<HTMLInputElement | null>(null);
  const registerTabRef = useRef<HTMLButtonElement | null>(null);
  const loginTabRef = useRef<HTMLButtonElement | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const deleteInputRef = useRef<HTMLInputElement | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);

  // 1. Handle redirect query parameters once
  useEffect(() => {
    const rawQuery = searchParams.toString();
    if (!rawQuery || handledQueryRef.current === rawQuery) {
      return;
    }

    const oauth = searchParams.get('oauth');
    const errorParam = searchParams.get('error');
    const loginParam = searchParams.get('login');
    const verified = searchParams.get('verified');
    const unsubscribed = searchParams.get('unsubscribed');

    if (!oauth && !errorParam && !loginParam && !verified && !unsubscribed) {
      return;
    }

    handledQueryRef.current = rawQuery;

    if (oauth === 'unconfigured') {
      showToast(t('profile.oauthUnconfigured'), 'info');
    } else if (errorParam === 'oauth_cancelled') {
      showToast(t('profile.oauthCancelled'), 'info');
    } else if (errorParam === 'oauth_state_invalid') {
      showToast(t('profile.oauthExpired'), 'error');
    } else if (errorParam) {
      showToast(t('profile.oauthFailed'), 'error');
    }

    if (loginParam === 'success') {
      showToast(t('profile.oauthSuccess'), 'success');
      void refreshSession();
    }

    if (verified === '1') {
      showToast(t('profile.emailVerifiedToast'), 'success');
      void refreshSession();
    } else if (verified === 'expired') {
      showToast(t('profile.emailVerifyExpired'), 'error');
    } else if (verified === 'invalid') {
      showToast(t('profile.emailVerifyInvalid'), 'error');
    }

    if (unsubscribed === '1') {
      showToast(t('profile.unsubscribedSuccess'), 'info');
      void refreshSession();
    } else if (unsubscribed === 'invalid') {
      showToast(t('profile.unsubscribedInvalid'), 'error');
    }

    if (typeof window !== 'undefined') {
      window.history.replaceState({}, document.title, pathname);
    }
  }, [pathname, refreshSession, searchParams, showToast, t]);

  // 2. Load captcha config when unauthenticated
  useEffect(() => {
    if (isAuthLoading || authenticated || captchaFetchedRef.current) {
      return;
    }
    captchaFetchedRef.current = true;
    void authApi
      .getCaptchaConfig()
      .then((cfg) => setCaptchaConfig(cfg))
      .catch(() => {
        // Leave captcha disabled if endpoint unreachable
      });
  }, [authenticated, isAuthLoading]);

  // 3. Load profile from /api/users/profile
  const loadProfile = useCallback(
    async (syncDefaultLocation = false) => {
      setIsLoadingProfile(true);
      setProfileLoadError(null);
      try {
        const res = await usersApi.getProfile();
        setProfileData(res);

        const combinedName = [res.user.firstName, res.user.lastName].filter(Boolean).join(' ').trim();
        setProfFullName(combinedName);
        setObFullName(combinedName);
        setProfGender(res.user.gender || '');
        setProfBirthDate(res.user.birthDate ? String(res.user.birthDate).slice(0, 10) : '');
        setProfPhone(extractChileanLocalPhone(res.user.phone || ''));
        setProfRut(res.user.rut ? formatChileanRutDisplay(res.user.rut) : '');

        if ((syncDefaultLocation || !deliveryLocationRef.current) && res.addresses.length > 0) {
          const defaultAddr = res.addresses.find((a) => a.isDefault) || res.addresses[0];
          if (defaultAddr) {
            saveDeliveryLocation(addressToSavedLocation(defaultAddr));
          }
        }
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
        setProfileLoadError(msg);
      } finally {
        setIsLoadingProfile(false);
      }
    },
    [saveDeliveryLocation, t]
  );

  useEffect(() => {
    if (isAuthLoading) {
      return;
    }
    if (authenticated) {
      void loadProfile(false);
    } else {
      setProfileData(null);
      setProfileLoadError(null);
    }
  }, [authenticated, isAuthLoading, authUser?.id, loadProfile]);

  // 4. Delete Account Modal focus trap & Escape handler
  useEffect(() => {
    if (!isDeleteModalOpen) {
      return;
    }

    const triggerEl = deleteTriggerRef.current;
    const focusTimer = window.setTimeout(() => {
      deleteInputRef.current?.focus();
    }, 30);

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeletingAccount) {
        setIsDeleteModalOpen(false);
        return;
      }

      if (event.key === 'Tab' && deleteDialogRef.current) {
        const focusable = Array.from(
          deleteDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first && last) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last && first) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      triggerEl?.focus();
    };
  }, [isDeleteModalOpen, isDeletingAccount]);

  // Handlers: Guest Auth
  const handleAuthTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = authMode === 'register' ? 'login' : 'register';
      setAuthMode(next);
      if (next === 'register') {
        registerTabRef.current?.focus();
      } else {
        loginTabRef.current?.focus();
      }
    }
  };

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanFirst = regFirstName.trim();
    const cleanLast = regLastName.trim();
    const cleanEmail = regEmail.trim();

    if (cleanFirst.length < 2 || !cleanEmail || regPassword.length < 8) {
      showToast(t('profile.passwordMinHint'), 'error');
      return;
    }

    if (captchaConfig.enabled && captchaConfig.siteKey && !regTurnstileToken) {
      showToast(t('profile.captchaRequired'), 'info');
      return;
    }

    setIsSubmittingAuth(true);
    try {
      const res = await authApi.registerClient({
        firstName: cleanFirst,
        lastName: cleanLast || undefined,
        email: cleanEmail,
        password: regPassword,
        marketingOptIn: regMarketingOptIn,
        turnstileToken: regTurnstileToken || undefined
      });
      showToast(res.message || t('profile.registerSuccess'), res.emailSent ? 'success' : 'info');
      await refreshSession();
      await loadProfile(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
      setRegTurnstileResetKey((prev) => prev + 1);
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = loginEmail.trim();
    if (!cleanEmail || !loginPassword) {
      return;
    }

    if (loginRequiresCaptcha && captchaConfig.enabled && captchaConfig.siteKey && !loginTurnstileToken) {
      showToast(t('profile.captchaRequired'), 'info');
      return;
    }

    setIsSubmittingAuth(true);
    setLoginLockedMessage(null);
    try {
      const res = await authApi.loginClient({
        email: cleanEmail,
        password: loginPassword,
        turnstileToken: loginRequiresCaptcha ? loginTurnstileToken : undefined
      });
      setLoginRequiresCaptcha(false);
      setLoginLockedMessage(null);
      showToast(res.message || t('profile.loginSuccess'), 'success');
      await refreshSession();
      await loadProfile(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.requiresCaptcha || err.code === 'CAPTCHA_REQUIRED') {
          setLoginRequiresCaptcha(true);
          setLoginTurnstileResetKey((prev) => prev + 1);
        }
        if (err.status === 423 || err.code === 'ACCOUNT_LOCKED') {
          const lockMsg = err.message || t('adminAuth.accountLockedHint');
          setLoginLockedMessage(lockMsg);
          showToast(lockMsg, 'error');
        } else {
          showToast(err.message || t('common.errorGeneric'), 'error');
          if (loginRequiresCaptcha) {
            setLoginTurnstileResetKey((prev) => prev + 1);
          }
        }
      } else {
        showToast(t('common.errorGeneric'), 'error');
      }
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  // Handlers: Onboarding
  const handleOnboardingSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValidChileanLocalPhone(obPhone)) {
      showToast(t('common.phoneInvalid'), 'error');
      obPhoneInputRef.current?.focus();
      return;
    }

    const cleanStreet = obStreet.trim();
    if (!cleanStreet) {
      showToast(t('branchModal.enterStreetError'), 'error');
      return;
    }

    const { firstName, lastName } = splitFullName(obFullName);
    if (!firstName) {
      return;
    }

    setIsSavingOnboarding(true);
    try {
      const res = await usersApi.completeOnboarding({
        firstName,
        lastName,
        phone: formatChileanFullPhone(obPhone),
        streetAndNumber: cleanStreet,
        apartmentOrFloor: obApt.trim() || null,
        label: obLabel.trim() || 'Casa',
        deliveryNotes: obNotes.trim() || null,
        lat: obCoords.lat,
        lng: obCoords.lng
      });
      saveDeliveryLocation(addressToSavedLocation(res.address));
      showToast(res.message || t('profile.onboardingSuccess'), 'success');
      await refreshSession();
      await loadProfile(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsSavingOnboarding(false);
    }
  };

  // Handlers: Repeat Last Order & Logout
  const handleRepeatLastOrder = async () => {
    setIsRepeatingOrder(true);
    try {
      const myOrders = await ordersApi.getMyOrders({
        ids: getGuestOrderIdsParam() || undefined,
        page: 1,
        limit: 1
      });
      const lastOrder = myOrders.orders?.[0] ?? myOrders.activeOrder;
      if (!lastOrder) {
        showToast(t('profile.noOrdersToRepeat'), 'info');
        return;
      }

      const rep = await ordersApi.repeatOrder(lastOrder.id, {
        branchId: selectedBranchId ?? lastOrder.branchId,
        guestToken: getGuestToken(lastOrder.id)
      });

      if (rep.cartItems.length > 0) {
        replaceItems(rep.cartItems);
        showToast(
          rep.message || t('orders.repeatSuccessToast'),
          rep.unavailableItems.length > 0 ? 'warning' : 'success'
        );
        openCart();
      } else {
        showToast(t('orders.repeatUnavailableError'), 'error');
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('orders.repeatUnavailableError');
      showToast(msg, 'error');
    } finally {
      setIsRepeatingOrder(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setProfileData(null);
    showToast(t('nav.logoutSuccess'), 'info');
  };

  // Handlers: Profile Edit
  const handleProfileSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!isValidChileanLocalPhone(profPhone)) {
      showToast(t('common.phoneInvalid'), 'error');
      profPhoneInputRef.current?.focus();
      return;
    }

    const trimmedRut = profRut.trim();
    if (trimmedRut && !isValidChileanRut(trimmedRut)) {
      showToast(t('common.rutInvalid'), 'error');
      return;
    }

    const { firstName, lastName } = splitFullName(profFullName);
    if (!firstName) {
      return;
    }

    setIsSavingProfile(true);
    try {
      await usersApi.updateProfile({
        firstName,
        lastName,
        gender: profGender,
        birthDate: profBirthDate || null,
        phone: formatChileanFullPhone(profPhone),
        rut: trimmedRut ? formatChileanRutDisplay(trimmedRut) : ''
      });
      showToast(t('profile.profileSavedToast'), 'success');
      await refreshSession();
      await loadProfile(false);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleResendVerification = async () => {
    setIsResendingVerification(true);
    try {
      const res = await authApi.resendVerification();
      showToast(res.message || t('profile.resendVerificationSuccess'), res.emailSent ? 'success' : 'info');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsResendingVerification(false);
    }
  };

  // Handlers: Addresses CRUD
  const handleAddAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanStreet = newAddrStreet.trim();
    if (!cleanStreet) {
      showToast(t('branchModal.enterStreetError'), 'error');
      return;
    }

    setIsSavingAddress(true);
    try {
      await usersApi.addAddress({
        streetAndNumber: cleanStreet,
        apartmentOrFloor: newAddrApt.trim() || null,
        label: newAddrLabel.trim() || 'Casa',
        deliveryNotes: newAddrNotes.trim() || null,
        lat: newAddrCoords.lat,
        lng: newAddrCoords.lng,
        isDefault: true
      });
      setNewAddrStreet('');
      setNewAddrCoords({ lat: null, lng: null });
      setNewAddrApt('');
      setNewAddrLabel('Casa');
      setNewAddrNotes('');
      setIsAddAddressOpen(false);
      showToast(t('profile.addressSavedToast'), 'success');
      await loadProfile(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleSetDefaultAddress = async (addressId: string) => {
    setBusyAddressId(addressId);
    try {
      await usersApi.setDefaultAddress(addressId);
      showToast(t('profile.addressDefaultToast'), 'success');
      await loadProfile(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyAddressId(null);
    }
  };

  const handleDeleteAddress = async (addressId: string) => {
    setBusyAddressId(addressId);
    try {
      await usersApi.deleteAddress(addressId);
      showToast(t('profile.addressDeletedToast'), 'info');
      await loadProfile(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyAddressId(null);
    }
  };

  // Handlers: Coupons
  const handleRedeemCoupon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCouponAlert(null);
    const normalizedCode = couponInput.trim().toUpperCase();
    if (!normalizedCode) {
      couponInputRef.current?.focus();
      return;
    }

    setIsRedeemingCoupon(true);
    try {
      const res = await usersApi.redeemCoupon(normalizedCode);
      setCouponInput('');
      showToast(res.message || t('profile.couponRedeemedToast'), 'success');
      await loadProfile(false);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setCouponAlert(msg);
      showToast(msg, 'error');
    } finally {
      setIsRedeemingCoupon(false);
    }
  };

  // Handlers: Ley 21.719 ARSOP
  const handleToggleMarketing = async () => {
    if (!profileData) {
      return;
    }
    const nextOptIn = !profileData.user.marketingOptIn;
    setIsUpdatingMarketing(true);
    try {
      const res = await usersApi.updateMarketingConsent(nextOptIn);
      showToast(res.message || t('profile.marketingUpdatedToast'), nextOptIn ? 'success' : 'info');
      await loadProfile(false);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsUpdatingMarketing(false);
    }
  };

  const handleExportPrivacyData = async () => {
    setIsExportingData(true);
    try {
      const resp = await fetch(usersApi.getPrivacyExportUrl(), {
        method: 'GET',
        credentials: 'include'
      });

      if (!resp.ok) {
        let errorMessage = t('common.errorGeneric');
        try {
          const payload = (await resp.json()) as { error?: string; message?: string };
          errorMessage = payload.error || payload.message || errorMessage;
        } catch {
          // Ignore JSON parse fallback
        }
        showToast(errorMessage, 'error');
        return;
      }

      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'mis-datos-rollsandrolls.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      showToast(t('profile.exportSuccessToast'), 'success');
    } catch {
      showToast(t('common.errorGeneric'), 'error');
    } finally {
      setIsExportingData(false);
    }
  };

  const handleConfirmDeleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDeletePhraseError(null);
    const trimmed = deleteConfirmPhrase.trim();
    if (trimmed.toUpperCase() !== 'ELIMINAR MI CUENTA') {
      const msg = t('profile.deleteAccountPhraseError');
      setDeletePhraseError(msg);
      showToast(msg, 'info');
      return;
    }

    setIsDeletingAccount(true);
    try {
      const res = await usersApi.deleteAccount(trimmed);
      setIsDeleteModalOpen(false);
      setDeleteConfirmPhrase('');
      setProfileData(null);
      setUserState(null, false);
      await refreshSession();
      showToast(res.message || t('profile.deleteAccountSuccessToast'), 'info');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setDeletePhraseError(msg);
      showToast(msg, 'error');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  // Loading Skeleton
  if (isAuthLoading || (authenticated && isLoadingProfile && !profileData)) {
    return (
      <main
        aria-busy="true"
        aria-label={t('common.loading')}
        className="mx-auto min-h-[60vh] w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6"
      >
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="h-24 animate-pulse rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6">
            <div className="mb-3 h-6 w-48 rounded bg-[var(--bg-elevated)]" />
            <div className="h-4 w-72 rounded bg-[var(--bg-elevated)]" />
          </div>
          <div className="h-80 animate-pulse rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6">
            <div className="mb-4 h-5 w-40 rounded bg-[var(--bg-elevated)]" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
              <div className="h-11 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            </div>
          </div>
        </div>
      </main>
    );
  }

  // Section A — Guest Auth View
  if (!authenticated) {
    const logoSrc = logoSrcFailed ? '/assets/logo.png' : branding.logoUrl || '/assets/logo.png';

    return (
      <main className="mx-auto flex w-full max-w-[var(--container-max)] flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
        <section className="w-full max-w-md rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-lg)] sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)]">
              {logoSrcFailed && !branding.logoUrl ? (
                <User className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
              ) : (
                <img
                  src={logoSrc}
                  alt={t('nav.profileTitle')}
                  className="h-full w-full object-cover"
                  onError={() => setLogoSrcFailed(true)}
                />
              )}
            </div>
            <h1 className="text-2xl font-extrabold text-[var(--text-main)]">{t('profile.guestTitle')}</h1>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">{t('profile.guestSubtitle')}</p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.assign(authApi.getGoogleOAuthUrl(window.location.origin));
              }
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-bold text-[var(--text-main)] shadow-[var(--shadow-sm)] transition hover:bg-[var(--bg-elevated)]"
          >
            <GoogleMarkIcon />
            <span>{t('profile.continueGoogle')}</span>
          </button>

          <div className="my-5 flex items-center gap-3 text-xs font-medium text-[var(--text-muted)]">
            <div className="h-px flex-1 bg-[var(--border-color)]" />
            <span>{t('profile.orEmailDivider')}</span>
            <div className="h-px flex-1 bg-[var(--border-color)]" />
          </div>

          <div
            role="tablist"
            aria-label={t('profile.guestTitle')}
            className="mb-5 grid grid-cols-2 gap-1.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-1"
          >
            <button
              ref={registerTabRef}
              type="button"
              role="tab"
              aria-selected={authMode === 'register'}
              onClick={() => setAuthMode('register')}
              onKeyDown={handleAuthTabKeyDown}
              className={`min-h-[44px] rounded-[var(--radius-sm)] px-3 py-2 text-sm font-bold transition ${
                authMode === 'register'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {t('profile.tabRegister')}
            </button>
            <button
              ref={loginTabRef}
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              onClick={() => setAuthMode('login')}
              onKeyDown={handleAuthTabKeyDown}
              className={`min-h-[44px] rounded-[var(--radius-sm)] px-3 py-2 text-sm font-bold transition ${
                authMode === 'login'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {t('profile.tabLogin')}
            </button>
          </div>

          {authMode === 'register' ? (
            <form role="tabpanel" onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={regFirstNameId}
                    className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    {t('profile.firstName')} <span className="text-[var(--color-primary-text)]">*</span>
                  </label>
                  <input
                    id={regFirstNameId}
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    autoComplete="given-name"
                    value={regFirstName}
                    onChange={(e) => setRegFirstName(e.target.value)}
                    placeholder={t('contact.firstNamePlaceholder')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={regLastNameId}
                    className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    {t('profile.lastName')}{' '}
                    <span className="font-normal text-[var(--text-muted)]">({t('common.optional')})</span>
                  </label>
                  <input
                    id={regLastNameId}
                    type="text"
                    maxLength={60}
                    autoComplete="family-name"
                    value={regLastName}
                    onChange={(e) => setRegLastName(e.target.value)}
                    placeholder={t('contact.lastNamePlaceholder')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={regEmailId}
                  className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('profile.email')} <span className="text-[var(--color-primary-text)]">*</span>
                </label>
                <input
                  id={regEmailId}
                  type="email"
                  required
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder={t('checkout.emailPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={regPasswordId}
                  className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('profile.password')} <span className="text-[var(--color-primary-text)]">*</span>
                </label>
                <input
                  id={regPasswordId}
                  type="password"
                  required
                  minLength={8}
                  maxLength={100}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">{t('profile.passwordMinHint')}</p>
              </div>

              <label
                htmlFor={regMarketingId}
                className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-xs text-[var(--text-muted)]"
              >
                <input
                  id={regMarketingId}
                  type="checkbox"
                  checked={regMarketingOptIn}
                  onChange={(e) => setRegMarketingOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>{t('profile.marketingOptIn')}</span>
              </label>

              <TurnstileWidget
                enabled={captchaConfig.enabled}
                siteKey={captchaConfig.siteKey}
                theme={theme}
                resetKey={regTurnstileResetKey}
                onTokenChange={setRegTurnstileToken}
              />

              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-3 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSubmittingAuth ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t('profile.creatingAccount')}</span>
                  </>
                ) : (
                  <span>{t('profile.createAccount')}</span>
                )}
              </button>
            </form>
          ) : (
            <form role="tabpanel" onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor={loginEmailId}
                  className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('profile.email')} <span className="text-[var(--color-primary-text)]">*</span>
                </label>
                <input
                  id={loginEmailId}
                  type="email"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={t('checkout.emailPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={loginPasswordId}
                  className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('profile.password')} <span className="text-[var(--color-primary-text)]">*</span>
                </label>
                <input
                  id={loginPasswordId}
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              {loginLockedMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] p-3 text-xs font-medium text-[var(--color-danger)]"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{loginLockedMessage}</span>
                </div>
              )}

              <TurnstileWidget
                enabled={loginRequiresCaptcha && captchaConfig.enabled}
                siteKey={captchaConfig.siteKey}
                theme={theme}
                resetKey={loginTurnstileResetKey}
                onTokenChange={setLoginTurnstileToken}
              />

              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-3 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSubmittingAuth ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t('profile.signingIn')}</span>
                  </>
                ) : (
                  <span>{t('profile.signIn')}</span>
                )}
              </button>
            </form>
          )}
        </section>
      </main>
    );
  }

  // Error fallback if authenticated profile fetch failed
  if (!profileData) {
    return (
      <main className="mx-auto flex w-full max-w-[var(--container-max)] flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div
          role="alert"
          className="flex max-w-md flex-col items-center gap-4 rounded-[var(--radius-xl)] border border-[var(--color-danger)]/30 bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-md)]"
        >
          <AlertCircle className="h-10 w-10 text-[var(--color-danger)]" aria-hidden="true" />
          <p className="text-sm font-semibold text-[var(--text-main)]">
            {profileLoadError || t('common.errorGeneric')}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadProfile(false)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{t('common.retry')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-semibold text-[var(--text-main)]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Section B — Onboarding View
  if (profileData.needsOnboarding) {
    return (
      <main className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <section className="mx-auto max-w-2xl rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-lg)] sm:p-8">
          <header className="mb-6 space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-bold text-[var(--color-primary-text)]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('profile.onboardingBadge')}</span>
            </span>
            <h1 className="text-2xl font-extrabold text-[var(--text-main)] sm:text-3xl">
              {t('profile.onboardingTitle')}
            </h1>
            <p className="text-sm text-[var(--text-muted)]">{t('profile.onboardingSubtitle')}</p>
          </header>

          <form onSubmit={handleOnboardingSubmit} className="space-y-4">
            <div>
              <label
                htmlFor={obFullNameId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('profile.fullName')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <input
                id={obFullNameId}
                type="text"
                required
                autoComplete="name"
                value={obFullName}
                onChange={(e) => setObFullName(e.target.value)}
                placeholder={t('checkout.fullNamePlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor={obPhoneId} className="text-sm font-semibold text-[var(--text-main)]">
                  {t('profile.phone')} <span className="text-[var(--color-primary-text)]">*</span>
                </label>
                <HelpHintButton text={t('checkout.phoneHelp')} ariaLabel={t('common.helpAriaLabel')} />
              </div>
              <div className="flex min-h-[44px] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] focus-within:border-[var(--color-primary)]">
                <span className="inline-flex items-center border-r border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-bold text-[var(--text-muted)]">
                  +56
                </span>
                <input
                  ref={obPhoneInputRef}
                  id={obPhoneId}
                  type="tel"
                  inputMode="numeric"
                  maxLength={9}
                  required
                  autoComplete="tel-national"
                  value={obPhone}
                  onChange={(e) => setObPhone(extractChileanLocalPhone(e.target.value))}
                  placeholder={t('checkout.phonePlaceholder')}
                  className="min-h-[44px] w-full bg-transparent px-3 py-2.5 text-sm text-[var(--text-main)] focus:outline-none"
                />
              </div>
            </div>

            <AddressAutocompleteField
              value={obStreet}
              coords={obCoords}
              googleMapsPublicKey={googleMapsPublicKey}
              required
              onChange={(nextStreet, nextCoords) => {
                setObStreet(nextStreet);
                setObCoords(nextCoords);
              }}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={obAptId}
                  className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
                >
                  {t('branchModal.apartmentLabel')}
                </label>
                <input
                  id={obAptId}
                  type="text"
                  maxLength={100}
                  value={obApt}
                  onChange={(e) => setObApt(e.target.value)}
                  placeholder={t('branchModal.apartmentPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={obLabelId}
                  className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
                >
                  {t('branchModal.addressAliasLabel')}
                </label>
                <input
                  id={obLabelId}
                  type="text"
                  maxLength={40}
                  value={obLabel}
                  onChange={(e) => setObLabel(e.target.value)}
                  placeholder={t('branchModal.addressAliasPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={obNotesId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('branchModal.deliveryNotesLabel')}
              </label>
              <input
                id={obNotesId}
                type="text"
                maxLength={250}
                value={obNotes}
                onChange={(e) => setObNotes(e.target.value)}
                placeholder={t('branchModal.deliveryNotesPlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={isSavingOnboarding}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-6 py-3 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSavingOnboarding ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{t('profile.saveOnboarding')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-5 py-3 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-danger)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          </form>
        </section>
      </main>
    );
  }

  // Section C — Complete Profile View
  const profileUser = profileData.user;
  const displayName = [profileUser.firstName, profileUser.lastName].filter(Boolean).join(' ').trim();
  const marketingOptIn = Boolean(profileUser.marketingOptIn);
  const adminShortcutHref = getDefaultAdminRoute(profileUser.role, enabledModules);

  return (
    <main className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-6 sm:px-6 sm:py-10">
      {/* Header Bar */}
      <header className="mb-6 flex flex-col justify-between gap-4 rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:p-6">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-bold text-[var(--color-primary-text)]">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('nav.profileTitle')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-[var(--text-main)] sm:text-3xl">
            {displayName ? `${t('profile.profileTitle')} — ${displayName}` : t('profile.profileTitle')}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">{t('profile.profileSubtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasOperationalRole && (
            <Link
              href={adminShortcutHref}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-secondary)] px-4 py-2.5 text-sm font-bold text-[var(--color-secondary-foreground)] transition hover:bg-[var(--color-secondary-hover)]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('profile.adminShortcut')}</span>
            </Link>
          )}

          <button
            type="button"
            disabled={isRepeatingOrder}
            onClick={() => void handleRepeatLastOrder()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
          >
            {isRepeatingOrder ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('profile.repeatLastOrder')}</span>
          </button>
        </div>
      </header>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Personal Data Card */}
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6 lg:col-span-6">
          <div className="mb-5 flex items-center gap-2.5">
            <User className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h2 className="text-lg font-extrabold text-[var(--text-main)]">
              {t('profile.personalDataTitle')}
            </h2>
          </div>

          <form onSubmit={handleProfileSave} className="space-y-4">
            <div>
              <label
                htmlFor={profFullNameId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('profile.fullName')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <input
                id={profFullNameId}
                type="text"
                required
                autoComplete="name"
                value={profFullName}
                onChange={(e) => setProfFullName(e.target.value)}
                placeholder={t('checkout.fullNamePlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={profGenderId}
                  className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
                >
                  {t('profile.gender')}
                </label>
                <select
                  id={profGenderId}
                  value={profGender}
                  onChange={(e) => setProfGender(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                >
                  <option value="">{t('common.selectOption')}</option>
                  <option value="Femenino">{t('profile.genderFemale')}</option>
                  <option value="Masculino">{t('profile.genderMale')}</option>
                  <option value="No binario">{t('profile.genderNonBinary')}</option>
                  <option value="Prefiero no decir">{t('profile.genderPreferNot')}</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={profBirthDateId} className="text-sm font-semibold text-[var(--text-main)]">
                    {t('profile.birthDate')}
                  </label>
                  <HelpHintButton text={t('profile.birthDateHelp')} ariaLabel={t('common.helpAriaLabel')} />
                </div>
                <input
                  id={profBirthDateId}
                  type="date"
                  value={profBirthDate}
                  onChange={(e) => setProfBirthDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={profEmailId} className="text-sm font-semibold text-[var(--text-main)]">
                  {t('profile.email')}
                </label>
                {profileUser.emailVerified !== false ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-success)]">
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('profile.emailVerified')}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-warning)]">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('profile.emailPending')}</span>
                  </span>
                )}
              </div>

              <input
                id={profEmailId}
                type="email"
                readOnly
                value={profileUser.email}
                className="min-h-[44px] w-full cursor-not-allowed rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-muted)]"
              />

              {profileUser.emailVerified === false && (
                <button
                  type="button"
                  disabled={isResendingVerification}
                  onClick={() => void handleResendVerification()}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] disabled:opacity-60"
                >
                  {isResendingVerification ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{t('profile.resendVerification')}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={profPhoneId} className="text-sm font-semibold text-[var(--text-main)]">
                    {t('profile.phone')} <span className="text-[var(--color-primary-text)]">*</span>
                  </label>
                  <HelpHintButton text={t('checkout.phoneHelp')} ariaLabel={t('common.helpAriaLabel')} />
                </div>
                <div className="flex min-h-[44px] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] focus-within:border-[var(--color-primary)]">
                  <span className="inline-flex items-center border-r border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-bold text-[var(--text-muted)]">
                    +56
                  </span>
                  <input
                    ref={profPhoneInputRef}
                    id={profPhoneId}
                    type="tel"
                    inputMode="numeric"
                    maxLength={9}
                    required
                    autoComplete="tel-national"
                    value={profPhone}
                    onChange={(e) => setProfPhone(extractChileanLocalPhone(e.target.value))}
                    placeholder={t('checkout.phonePlaceholder')}
                    className="min-h-[44px] w-full bg-transparent px-3 py-2.5 text-sm text-[var(--text-main)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={profRutId} className="text-sm font-semibold text-[var(--text-main)]">
                    {t('profile.rut')}{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      ({t('common.optional')})
                    </span>
                  </label>
                  <HelpHintButton text={t('profile.rutHelp')} ariaLabel={t('common.helpAriaLabel')} />
                </div>
                <input
                  id={profRutId}
                  type="text"
                  maxLength={15}
                  value={profRut}
                  onChange={(e) => setProfRut(e.target.value)}
                  onBlur={() => {
                    if (profRut.trim() && isValidChileanRut(profRut)) {
                      setProfRut(formatChileanRutDisplay(profRut));
                    }
                  }}
                  placeholder={t('checkout.rutPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={isSavingProfile}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSavingProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{t('profile.saveProfile')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-danger)] hover:text-[var(--color-danger)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Right: Addresses CRUD & Coupons */}
        <div className="space-y-6 lg:col-span-6">
          {/* Saved Addresses Card */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Home className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
                <h2 className="text-lg font-extrabold text-[var(--text-main)]">
                  {t('profile.savedAddressesTitle')}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setIsAddAddressOpen((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
              >
                {isAddAddressOpen ? (
                  <>
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>{t('common.cancel')}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>{t('profile.addAddress')}</span>
                  </>
                )}
              </button>
            </div>

            {isAddAddressOpen && (
              <form
                onSubmit={handleAddAddress}
                className="mb-5 space-y-3.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
              >
                <AddressAutocompleteField
                  value={newAddrStreet}
                  coords={newAddrCoords}
                  googleMapsPublicKey={googleMapsPublicKey}
                  required
                  onChange={(nextStreet, nextCoords) => {
                    setNewAddrStreet(nextStreet);
                    setNewAddrCoords(nextCoords);
                  }}
                />

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={newAddrAptId}
                      className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                    >
                      {t('branchModal.apartmentLabel')}
                    </label>
                    <input
                      id={newAddrAptId}
                      type="text"
                      maxLength={100}
                      value={newAddrApt}
                      onChange={(e) => setNewAddrApt(e.target.value)}
                      placeholder={t('branchModal.apartmentPlaceholder')}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={newAddrLabelId}
                      className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                    >
                      {t('branchModal.addressAliasLabel')}
                    </label>
                    <input
                      id={newAddrLabelId}
                      type="text"
                      maxLength={40}
                      value={newAddrLabel}
                      onChange={(e) => setNewAddrLabel(e.target.value)}
                      placeholder={t('branchModal.addressAliasPlaceholder')}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={newAddrNotesId}
                    className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    {t('branchModal.deliveryNotesLabel')}
                  </label>
                  <input
                    id={newAddrNotesId}
                    type="text"
                    maxLength={250}
                    value={newAddrNotes}
                    onChange={(e) => setNewAddrNotes(e.target.value)}
                    placeholder={t('branchModal.deliveryNotesPlaceholder')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingAddress}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-4 py-2.5 text-sm font-bold text-[var(--color-primary-foreground)] transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                >
                  {isSavingAddress ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{t('profile.saveAddress')}</span>
                </button>
              </form>
            )}

            {profileData.addresses.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-4 text-center text-sm text-[var(--text-muted)]">
                {t('profile.noAddresses')}
              </p>
            ) : (
              <ul className="space-y-3">
                {profileData.addresses.map((addr) => {
                  const isBusy = busyAddressId === addr.id;
                  return (
                    <li
                      key={addr.id}
                      className={`flex flex-col justify-between gap-3 rounded-[var(--radius-md)] border p-3.5 sm:flex-row sm:items-center ${
                        addr.isDefault
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/8'
                          : 'border-[var(--border-color)] bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-[var(--text-main)]">
                            {addr.label || 'Casa'}
                          </span>
                          {addr.isDefault && (
                            <span className="inline-flex items-center rounded-full bg-[var(--color-success-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-success)]">
                              {t('profile.defaultBadge')}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-[var(--text-main)]">
                          {addr.streetAndNumber}
                          {addr.apartmentOrFloor ? ` • ${addr.apartmentOrFloor}` : ''}
                        </p>
                        {addr.deliveryNotes && (
                          <p className="text-xs text-[var(--text-muted)]">{addr.deliveryNotes}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {!addr.isDefault && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetDefaultAddress(addr.id)}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
                          >
                            {t('profile.setDefault')}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          aria-label={t('profile.deleteAddressLabel')}
                          onClick={() => void handleDeleteAddress(addr.id)}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--color-danger)] transition hover:border-[var(--color-danger)] hover:bg-[var(--color-danger-bg)] disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Coupons Card */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <Tag className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <h2 className="text-lg font-extrabold text-[var(--text-main)]">{t('profile.couponsTitle')}</h2>
            </div>

            {profileData.coupons.length === 0 ? (
              <p className="mb-4 rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-4 text-center text-sm text-[var(--text-muted)]">
                {t('profile.noCoupons')}
              </p>
            ) : (
              <ul className="mb-4 space-y-2.5">
                {profileData.coupons.map((coupon: CouponDto) => {
                  const discountText =
                    coupon.discountType === 'PERCENT'
                      ? t('profile.couponPercentDesc', { value: coupon.discountValue })
                      : t('profile.couponFixedDesc', { value: formatCurrency(coupon.discountValue) });

                  return (
                    <li
                      key={coupon.id}
                      className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] p-3.5"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-extrabold tracking-wide text-[var(--text-main)]">
                            {coupon.code}
                          </span>
                          {Boolean(coupon.assignedUserId) && (
                            <span className="inline-flex items-center rounded-full bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-bold text-[var(--color-warning)]">
                              {t('profile.personalCouponBadge')}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[var(--text-main)]">{discountText}</p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                          {coupon.expiresAt && (
                            <span>
                              {t('profile.couponExpires', {
                                date: formatDate(coupon.expiresAt, { dateStyle: 'short' })
                              })}
                            </span>
                          )}
                          {coupon.minOrderAmount != null && coupon.minOrderAmount > 0 && (
                            <span>{`>= ${formatCurrency(coupon.minOrderAmount)}`}</span>
                          )}
                        </div>
                        {coupon.description && (
                          <p className="text-xs text-[var(--text-muted)]">{coupon.description}</p>
                        )}
                      </div>

                      <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 text-xs font-bold text-[var(--color-success)]">
                        {t('profile.couponActiveBadge')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {couponAlert && (
              <div
                role="alert"
                className="mb-3 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--color-danger)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{couponAlert}</span>
              </div>
            )}

            <form onSubmit={handleRedeemCoupon} className="flex flex-col gap-2.5 sm:flex-row">
              <div className="flex-1">
                <label htmlFor={couponCodeId} className="sr-only">
                  {t('profile.redeemCoupon')}
                </label>
                <input
                  ref={couponInputRef}
                  id={couponCodeId}
                  type="text"
                  maxLength={64}
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder={t('profile.redeemPlaceholder')}
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2 text-sm font-mono uppercase text-[var(--text-main)] placeholder:font-sans placeholder:normal-case placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isRedeemingCoupon}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-secondary)] px-4 py-2.5 text-sm font-bold text-[var(--color-secondary-foreground)] transition hover:bg-[var(--color-secondary-hover)] disabled:opacity-60"
              >
                {isRedeemingCoupon && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{t('profile.redeemCoupon')}</span>
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Bottom Full-Width: Ley N° 21.719 ARSOP Privacy Card */}
      <section className="mt-6 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="mb-5 flex flex-col justify-between gap-3 border-b border-[var(--border-color)] pb-4 sm:flex-row sm:items-start">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-[var(--color-secondary-text)]" aria-hidden="true" />
              <h2 className="text-lg font-extrabold text-[var(--text-main)]">{t('profile.privacyTitle')}</h2>
            </div>
            <p className="max-w-3xl text-sm text-[var(--text-muted)]">{t('profile.privacySubtitle')}</p>
          </div>
          <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--color-secondary)]/12 px-3 py-1 text-xs font-bold text-[var(--color-secondary-text)]">
            {t('profile.privacyComplianceBadge')}
          </span>
        </div>

        <div className="mb-5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={marketingSwitchId} className="text-sm font-bold text-[var(--text-main)]">
                  {t('profile.marketingSwitch')}
                </label>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    marketingOptIn
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  {marketingOptIn ? t('profile.marketingActiveBadge') : t('profile.marketingInactiveBadge')}
                </span>
              </div>

              <p className="text-xs text-[var(--text-muted)]">
                {marketingOptIn && profileUser.marketingOptInAt
                  ? t('profile.marketingActiveSince', {
                      date: formatDate(profileUser.marketingOptInAt, { dateStyle: 'medium' })
                    })
                  : !marketingOptIn && profileUser.marketingOptOutAt
                    ? t('profile.marketingRevokedOn', {
                        date: formatDate(profileUser.marketingOptOutAt, { dateStyle: 'medium' })
                      })
                    : t('profile.marketingNoConsent')}
              </p>
            </div>

            <button
              id={marketingSwitchId}
              type="button"
              role="switch"
              aria-checked={marketingOptIn}
              disabled={isUpdatingMarketing}
              onClick={() => void handleToggleMarketing()}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-full)] px-1 transition disabled:opacity-60"
            >
              <span
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                  marketingOptIn ? 'bg-[var(--color-secondary)]' : 'bg-[var(--border-color)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    marketingOptIn ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>

          {marketingOptIn && !profileUser.birthDate && (
            <p className="mt-3 rounded-[var(--radius-sm)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--color-warning)]">
              {t('profile.marketingBirthdateHint')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isExportingData}
            onClick={() => void handleExportPrivacyData()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-bold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)] disabled:opacity-60"
          >
            {isExportingData ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('profile.exportData')}</span>
          </button>

          <button
            type="button"
            onClick={() => triggerOpenLegalPolicies('politica-de-privacidad')}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--text-main)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary-text)]"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>{t('profile.readPrivacyPolicy')}</span>
          </button>

          {!hasOperationalRole && (
            <button
              ref={deleteTriggerRef}
              type="button"
              onClick={() => {
                setDeleteConfirmPhrase('');
                setDeletePhraseError(null);
                setIsDeleteModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-2.5 text-sm font-bold text-[var(--color-danger)] transition hover:border-[var(--color-danger)] sm:ml-auto"
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              <span>{t('profile.deleteAccount')}</span>
            </button>
          )}
        </div>
      </section>

      {/* Delete Account Modal */}
      {isDeleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!isDeletingAccount) {
              setIsDeleteModalOpen(false);
            }
          }}
        >
          <div
            ref={deleteDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteModalTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-lg)]"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
                  <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 id={deleteModalTitleId} className="text-lg font-extrabold text-[var(--text-main)]">
                  {t('profile.deleteAccountModalTitle')}
                </h2>
              </div>

              <button
                type="button"
                disabled={isDeletingAccount}
                aria-label={t('common.close')}
                onClick={() => setIsDeleteModalOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <p className="mb-4 rounded-[var(--radius-md)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] p-3.5 text-xs leading-relaxed text-[var(--color-danger)]">
              {t('profile.deleteAccountWarning')}
            </p>

            <form onSubmit={handleConfirmDeleteAccount} className="space-y-4">
              <div>
                <label
                  htmlFor={deletePhraseId}
                  className="mb-1.5 block text-xs font-bold text-[var(--text-main)]"
                >
                  {t('profile.deleteAccountConfirmPrompt')}
                </label>
                <input
                  ref={deleteInputRef}
                  id={deletePhraseId}
                  type="text"
                  autoComplete="off"
                  value={deleteConfirmPhrase}
                  onChange={(e) => setDeleteConfirmPhrase(e.target.value)}
                  placeholder="ELIMINAR MI CUENTA"
                  className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 font-mono text-sm text-[var(--text-main)] focus:border-[var(--color-danger)] focus:outline-none"
                />
                {deletePhraseError && (
                  <p role="alert" className="mt-1.5 text-xs font-semibold text-[var(--color-danger)]">
                    {deletePhraseError}
                  </p>
                )}
              </div>

              <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isDeletingAccount}
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-main)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isDeletingAccount}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-danger)] px-4 py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-60"
                >
                  {isDeletingAccount && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>
                    {isDeletingAccount
                      ? t('profile.deleteAccountSubmitting')
                      : t('profile.deleteAccountConfirmButton')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
