'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  Flame,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Truck,
  UtensilsCrossed,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useBranchLocation } from '@/components/providers/BranchLocationProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { catalogApi } from '@/lib/api/catalog';
import type {
  CategoryDto,
  ProductDto,
  PublicCatalogResponse
} from '@/types/api';
import { ProductCustomizeModal } from './ProductCustomizeModal';
import { resolveProductRecipeConfig } from './RollBuilderPanel';

const FULL_CATALOG_CACHE_KEY = 'sushi1010_catalog_full_v1';
const SESSION_CATALOG_CACHE_KEY = 'sushi1010_catalog_session_v1';
const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000;
const HERO_AUTOPLAY_MS = 5500;
const SCROLL_SPY_LOCK_MS = 850;

interface CachedFullCatalogPayload extends PublicCatalogResponse {
  branchKey?: string;
  savedAt?: number;
}

function getTimeInTimezoneHHMM(timezone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('es-CL', {
      timeZone: timezone || 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date());
    const rawHour = parts.find((part) => part.type === 'hour')?.value ?? '';
    const rawMinute = parts.find((part) => part.type === 'minute')?.value ?? '';
    if (!rawHour || !rawMinute) {
      return null;
    }
    const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
    const minute = rawMinute.padStart(2, '0');
    return `${hour}:${minute}`;
  } catch {
    return null;
  }
}

function parseTimeMinutes(hhmm: string | undefined): number | null {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) {
    return null;
  }
  const [hStr, mStr] = hhmm.trim().split(':');
  const h = Number.parseInt(hStr ?? '', 10);
  const m = Number.parseInt(mStr ?? '', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return null;
  }
  return h * 60 + m;
}

function isTimeWithinRange(currentHHMM: string, openHHMM: string, closeHHMM: string): boolean {
  const curr = parseTimeMinutes(currentHHMM);
  const open = parseTimeMinutes(openHHMM);
  const close = parseTimeMinutes(closeHHMM);
  if (curr === null || open === null || close === null) {
    return true;
  }
  if (open === close) {
    return true;
  }
  if (open < close) {
    return curr >= open && curr <= close;
  }
  return curr >= open || curr <= close;
}

function readCachedCatalog(branchId: string | null): PublicCatalogResponse | null {
  const cacheKey = branchId || '__ALL__';
  const keysToTry = [FULL_CATALOG_CACHE_KEY, SESSION_CATALOG_CACHE_KEY];

  for (const storageKey of keysToTry) {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) {
        continue;
      }
      const parsed = JSON.parse(raw) as Partial<CachedFullCatalogPayload>;
      const matchesBranch = parsed.branchKey === cacheKey || parsed.branchId === cacheKey;
      const isFresh =
        typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt < CATALOG_CACHE_TTL_MS;
      const hasCategories = Array.isArray(parsed.categories) && parsed.categories.length > 0;
      const hasProducts = Array.isArray(parsed.products);

      if (matchesBranch && isFresh && hasCategories && hasProducts) {
        return {
          categories: parsed.categories as CategoryDto[],
          products: parsed.products as ProductDto[],
          featuredSlides: Array.isArray(parsed.featuredSlides) ? parsed.featuredSlides : [],
          branchId: parsed.branchId ?? branchId,
          customBuilderEnabled:
            typeof parsed.customBuilderEnabled === 'boolean' ? parsed.customBuilderEnabled : true,
          catalogOptions: parsed.catalogOptions ?? null
        };
      }
    } catch {
      // Ignore storage/parse errors
    }
  }
  return null;
}

function writeCachedCatalog(branchId: string | null, data: PublicCatalogResponse) {
  const cacheKey = branchId || '__ALL__';
  const payload = JSON.stringify({
    branchKey: cacheKey,
    branchId: cacheKey,
    savedAt: Date.now(),
    categories: data.categories,
    products: data.products,
    featuredSlides: data.featuredSlides,
    customBuilderEnabled: data.customBuilderEnabled,
    catalogOptions: data.catalogOptions
  });

  for (const storageKey of [FULL_CATALOG_CACHE_KEY, SESSION_CATALOG_CACHE_KEY]) {
    try {
      window.sessionStorage.setItem(storageKey, payload);
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function CatalogView() {
  const { tenant, storeStatus, enabledModules } = useBootstrap();
  const {
    selectedBranchId,
    selectedBranch,
    deliveryMode,
    isHydrated: isBranchHydrated
  } = useBranchLocation();
  const { t, formatCurrency } = useI18n();
  const { showToast } = useToast();

  const [catalog, setCatalog] = useState<PublicCatalogResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [withinLiveSchedule, setWithinLiveSchedule] = useState<boolean>(
    storeStatus.withinSchedule
  );
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategorySlug, setActiveCategorySlug] = useState<string>('');
  const [selectedProduct, setSelectedProduct] = useState<ProductDto | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const [pillsCanScrollLeft, setPillsCanScrollLeft] = useState(false);
  const [pillsCanScrollRight, setPillsCanScrollRight] = useState(false);
  const [pillsHasOverflow, setPillsHasOverflow] = useState(false);

  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  const pillsTrackRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const touchStartXRef = useRef<number | null>(null);
  const spyLockedRef = useRef(false);
  const spyUnlockTimerRef = useRef<number | null>(null);
  const spyRafRef = useRef<number | null>(null);
  const fetchRequestIdRef = useRef(0);
  const initialHashAppliedRef = useRef(false);

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const tRef = useRef(t);
  tRef.current = t;

  const timezone = tenant.timezone || storeStatus.timezone || 'America/Santiago';

  // Live 60s schedule evaluation in tenant timezone (America/Santiago default)
  useEffect(() => {
    const evaluateSchedule = () => {
      if (storeStatus.openTime && storeStatus.closeTime) {
        const nowHHMM = getTimeInTimezoneHHMM(timezone);
        if (nowHHMM) {
          setWithinLiveSchedule(
            isTimeWithinRange(nowHHMM, storeStatus.openTime, storeStatus.closeTime)
          );
          return;
        }
      }
      setWithinLiveSchedule(Boolean(storeStatus.isOpen));
    };

    evaluateSchedule();
    const interval = window.setInterval(evaluateSchedule, 60_000);
    return () => window.clearInterval(interval);
  }, [storeStatus.closeTime, storeStatus.isOpen, storeStatus.openTime, timezone]);

  // Load catalog with 15m sessionStorage cache + background refresh
  const fetchCatalog = useCallback(async (branchId: string | null, useCacheFirst: boolean) => {
    const requestId = ++fetchRequestIdRef.current;
    let hydratedFromCache = false;

    if (useCacheFirst) {
      const cached = readCachedCatalog(branchId);
      if (cached) {
        setCatalog(cached);
        setIsLoading(false);
        setLoadError(false);
        hydratedFromCache = true;
      }
    }

    if (!hydratedFromCache) {
      setIsLoading(true);
      setLoadError(false);
    }

    try {
      const fresh = await catalogApi.getCatalog(branchId);
      if (fetchRequestIdRef.current !== requestId) {
        return;
      }
      setCatalog(fresh);
      setLoadError(false);
      setIsLoading(false);
      writeCachedCatalog(branchId, fresh);
    } catch {
      if (fetchRequestIdRef.current !== requestId) {
        return;
      }
      setIsLoading(false);
      if (!hydratedFromCache) {
        setLoadError(true);
        showToastRef.current(tRef.current('catalog.loadError'), 'error');
      }
    }
  }, []);

  useEffect(() => {
    if (!isBranchHydrated) {
      return;
    }
    void fetchCatalog(selectedBranchId, true);
  }, [fetchCatalog, isBranchHydrated, selectedBranchId]);

  const sortedCategories = useMemo(() => {
    if (!catalog?.categories?.length) {
      return [];
    }
    return [...catalog.categories].sort((a, b) => a.sortOrder - b.sortOrder);
  }, [catalog?.categories]);

  const customBuilderActive =
    enabledModules.customBuilder !== false && catalog?.customBuilderEnabled !== false;

  const heroSlides = useMemo(() => {
    if (!catalog) {
      return [];
    }
    if (catalog.featuredSlides.length > 0) {
      return catalog.featuredSlides;
    }
    return catalog.products.slice(0, 3);
  }, [catalog]);

  useEffect(() => {
    setCurrentSlide((prev) => (heroSlides.length > 0 && prev >= heroSlides.length ? 0 : prev));
  }, [heroSlides.length]);

  // Hero 5.5s auto-advance (paused on hover / focus-within)
  useEffect(() => {
    if (heroSlides.length <= 1 || isHeroPaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroSlides.length);
    }, HERO_AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [heroSlides.length, isHeroPaused]);

  const goToSlide = useCallback(
    (index: number) => {
      if (heroSlides.length === 0) {
        return;
      }
      const normalized = ((index % heroSlides.length) + heroSlides.length) % heroSlides.length;
      setCurrentSlide(normalized);
    },
    [heroSlides.length]
  );

  const handleCloseModal = useCallback(() => setSelectedProduct(null), []);

  // Filtered categories & products
  const normalizedSearch = searchQuery.trim().toLowerCase();

  const categorySections = useMemo(() => {
    if (!catalog) {
      return [];
    }
    return sortedCategories
      .map((category) => {
        const items = catalog.products.filter((product) => {
          const belongs =
            product.categoryId === category.id || product.category?.slug === category.slug;
          if (!belongs) {
            return false;
          }
          if (!normalizedSearch) {
            return true;
          }
          const haystack = `${product.name} ${product.description || ''}`.toLowerCase();
          return haystack.includes(normalizedSearch);
        });
        return { category, items };
      })
      .filter((section) => section.items.length > 0);
  }, [catalog, normalizedSearch, sortedCategories]);

  useEffect(() => {
    if (sortedCategories.length > 0 && !activeCategorySlug) {
      setActiveCategorySlug(sortedCategories[0]?.slug ?? '');
    }
  }, [activeCategorySlug, sortedCategories]);

  // Measure sticky header + #carta bar heights -> CSS variables
  const getStickyOffsets = useCallback(() => {
    const headerEl = document.querySelector('header');
    const headerH = headerEl ? Math.floor(headerEl.getBoundingClientRect().height) : 69;
    const stickyH = stickyBarRef.current
      ? Math.floor(stickyBarRef.current.getBoundingClientRect().height)
      : 79;
    return {
      headerH,
      stickyH,
      scrollOffset: Math.ceil(headerH + stickyH + 14),
      activationLine: headerH + stickyH + 24
    };
  }, []);

  useEffect(() => {
    const syncOffsets = () => {
      const { headerH, scrollOffset } = getStickyOffsets();
      document.documentElement.style.setProperty('--header-height', `${headerH}px`);
      document.documentElement.style.setProperty('--sticky-scroll-offset', `${scrollOffset}px`);
    };

    syncOffsets();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncOffsets) : null;
    const headerEl = document.querySelector('header');
    if (observer && headerEl) {
      observer.observe(headerEl);
    }
    if (observer && stickyBarRef.current) {
      observer.observe(stickyBarRef.current);
    }
    window.addEventListener('resize', syncOffsets, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncOffsets);
    };
  }, [catalog, getStickyOffsets]);

  // Category pills horizontal overflow state & horizontal centering
  const updatePillsOverflow = useCallback(() => {
    const track = pillsTrackRef.current;
    if (!track) {
      return;
    }
    const maxScroll = track.scrollWidth - track.clientWidth;
    const hasOverflow = maxScroll > 4;
    setPillsHasOverflow(hasOverflow);
    setPillsCanScrollLeft(track.scrollLeft > 4);
    setPillsCanScrollRight(hasOverflow && track.scrollLeft < maxScroll - 4);
  }, []);

  useEffect(() => {
    updatePillsOverflow();
    const track = pillsTrackRef.current;
    if (!track) {
      return;
    }
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePillsOverflow) : null;
    observer?.observe(track);
    return () => observer?.disconnect();
  }, [sortedCategories.length, updatePillsOverflow]);

  const centerPillHorizontally = useCallback((slug: string) => {
    const track = pillsTrackRef.current;
    if (!track || !slug) {
      return;
    }
    const pillEl = track.querySelector<HTMLElement>(`[data-cat-pill="${CSS.escape(slug)}"]`);
    if (!pillEl) {
      return;
    }
    const targetLeft = pillEl.offsetLeft - (track.clientWidth - pillEl.offsetWidth) / 2;
    track.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth'
    });
  }, []);

  const lockScrollSpy = useCallback(() => {
    spyLockedRef.current = true;
    if (spyUnlockTimerRef.current !== null) {
      window.clearTimeout(spyUnlockTimerRef.current);
    }
    spyUnlockTimerRef.current = window.setTimeout(() => {
      spyLockedRef.current = false;
    }, SCROLL_SPY_LOCK_MS);
  }, []);

  const scrollToCategorySection = useCallback(
    (slug: string) => {
      setActiveCategorySlug(slug);
      centerPillHorizontally(slug);
      lockScrollSpy();

      const performScroll = () => {
        const targetEl = document.getElementById(`cat-${slug}`);
        if (!targetEl) {
          return;
        }
        const { scrollOffset } = getStickyOffsets();
        const top = Math.max(
          0,
          targetEl.getBoundingClientRect().top + window.scrollY - scrollOffset
        );
        window.scrollTo({ top, behavior: 'smooth' });
      };

      const isHiddenBySearch =
        normalizedSearch.length > 0 &&
        !categorySections.some((sec) => sec.category.slug === slug);

      if (isHiddenBySearch) {
        setSearchQuery('');
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(performScroll);
        });
      } else {
        performScroll();
      }
    },
    [
      categorySections,
      centerPillHorizontally,
      getStickyOffsets,
      lockScrollSpy,
      normalizedSearch.length
    ]
  );

  // requestAnimationFrame Scroll-Spy
  useEffect(() => {
    if (categorySections.length === 0) {
      return;
    }

    const evaluateScrollSpy = () => {
      spyRafRef.current = null;
      if (spyLockedRef.current) {
        return;
      }

      const { activationLine } = getStickyOffsets();
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;

      let nextSlug = categorySections[0]?.category.slug ?? '';

      if (nearBottom) {
        nextSlug = categorySections[categorySections.length - 1]?.category.slug ?? nextSlug;
      } else {
        for (const section of categorySections) {
          const el = document.getElementById(`cat-${section.category.slug}`);
          if (!el) {
            continue;
          }
          if (el.getBoundingClientRect().top <= activationLine) {
            nextSlug = section.category.slug;
          }
        }
      }

      if (nextSlug) {
        setActiveCategorySlug((prev) => {
          if (prev !== nextSlug) {
            centerPillHorizontally(nextSlug);
            return nextSlug;
          }
          return prev;
        });
      }
    };

    const handleScroll = () => {
      if (spyLockedRef.current || spyRafRef.current !== null) {
        return;
      }
      spyRafRef.current = window.requestAnimationFrame(evaluateScrollSpy);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (spyRafRef.current !== null) {
        window.cancelAnimationFrame(spyRafRef.current);
        spyRafRef.current = null;
      }
    };
  }, [categorySections, centerPillHorizontally, getStickyOffsets]);

  // Handle initial URL hash (#search, #cat-<slug>, #<slug>)
  useEffect(() => {
    if (initialHashAppliedRef.current || sortedCategories.length === 0) {
      return;
    }
    const rawHash = window.location.hash.replace(/^#/, '');
    if (!rawHash) {
      initialHashAppliedRef.current = true;
      return;
    }

    const timer = window.setTimeout(() => {
      initialHashAppliedRef.current = true;
      if (rawHash === 'search') {
        if (searchInputRef.current) {
          searchInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          searchInputRef.current.focus();
        }
        return;
      }
      const slugCandidate = rawHash.startsWith('cat-') ? rawHash.slice(4) : rawHash;
      if (sortedCategories.some((c) => c.slug === slugCandidate)) {
        scrollToCategorySection(slugCandidate);
      }
    }, 80);

    return () => {
      window.clearTimeout(timer);
    };
  }, [scrollToCategorySection, sortedCategories]);

  useEffect(() => {
    return () => {
      if (spyUnlockTimerRef.current !== null) {
        window.clearTimeout(spyUnlockTimerRef.current);
      }
    };
  }, []);

  const handlePillsArrow = (direction: -1 | 1) => {
    const track = pillsTrackRef.current;
    if (!track) {
      return;
    }
    const delta = Math.max(track.clientWidth * 0.75, 120) * direction;
    track.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handlePillKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const track = pillsTrackRef.current;
    if (!track) {
      return;
    }
    const buttons = Array.from(track.querySelectorAll<HTMLButtonElement>('[data-cat-pill]'));
    if (buttons.length === 0) {
      return;
    }

    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (index + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (index - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = buttons.length - 1;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      buttons[nextIdx]?.focus();
    }
  };

  const handleProductClick = (product: ProductDto) => {
    if (!product.isAvailable) {
      showToast(t('catalog.soldOutToast'), 'error');
      return;
    }
    setSelectedProduct(product);
  };

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  // Schedule status computation
  const openTimeLabel = storeStatus.openTime || '11:00';
  const closeTimeLabel = storeStatus.closeTime || '23:00';
  const scheduleBadge = (() => {
    if (selectedBranch && selectedBranch.isOpen === false) {
      return {
        isOpen: false,
        title: t('common.closed'),
        subtitle: t('catalog.welcomeSchedulePausedBranch', {
          commune: selectedBranch.commune || selectedBranch.name
        })
      };
    }
    if (storeStatus.isManuallyPaused) {
      return {
        isOpen: false,
        title: t('common.closed'),
        subtitle: t('catalog.welcomeSchedulePaused')
      };
    }
    if (withinLiveSchedule) {
      return {
        isOpen: true,
        title: t('common.open'),
        subtitle: `${openTimeLabel} - ${closeTimeLabel} hrs`
      };
    }
    return {
      isOpen: false,
      title: t('common.closed'),
      subtitle: `${openTimeLabel} - ${closeTimeLabel} hrs`
    };
  })();

  const fullSlogan = t('catalog.welcomeBrandSlogan').trim();
  const baseDeliveryFee =
    selectedBranch && selectedBranch.deliveryBaseFee > 0
      ? selectedBranch.deliveryBaseFee
      : storeStatus.deliveryFixedPrice;
  const activeBranchLabel = selectedBranch?.commune || selectedBranch?.name || '';
  const showWeatherSurcharge =
    deliveryMode === 'DELIVERY' &&
    Boolean(storeStatus.weatherSurchargeActive) &&
    storeStatus.weatherSurchargeAmount > 0;

  return (
    <div className="flex flex-1 flex-col">
      {/* 1 & 2. Brand Hero Stage (Tokenized Gradient + 2x Retina Watermark Tiles + Brushstrokes + Carousel) */}
      <div
        className="relative overflow-hidden border-b border-white/10 bg-[var(--hero-stage-bg)]"
        style={{
          backgroundImage: 'var(--hero-stage-gradient)'
        }}
      >
        {/* Capa 1: Patrón de marcas de agua multiplicadas en alta nitidez (2x Retina sin costuras) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-repeat"
          style={{
            backgroundImage: "url('/assets/hero/brand-watermark-tile.webp')",
            backgroundSize: '98px 98px',
            backgroundPosition: 'center top'
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/55"
        />

        {/* 1. Brand Welcome Banner (Black Shadow Brush + Red Brush + Operational Context) */}
        <section className="relative z-10 mx-auto w-full max-w-[var(--container-max)] px-4 pb-2.5 pt-2.5 sm:px-6 sm:pb-3.5 sm:pt-3.5">
          <div className="flex flex-col items-center justify-between gap-3 md:flex-row md:items-center md:gap-6">
            {/* Brush con proporción natural exacta (942x447) sin deformación */}
            <div className="relative aspect-[942/447] w-[265px] shrink-0 sm:w-[325px] md:w-[365px]">
              {/* Capa 2: Pincelada negra desplazada como sombra detrás de la roja */}
              <Image
                src="/assets/hero/brush-black.webp"
                alt=""
                aria-hidden="true"
                width={942}
                height={447}
                priority
                className="pointer-events-none absolute inset-0 h-full w-full translate-x-2 translate-y-1.5 select-none object-contain opacity-95 sm:translate-x-2.5 sm:translate-y-2"
              />

              {/* Capa 3: Pincelada roja principal */}
              <Image
                src="/assets/hero/brush-red.webp"
                alt=""
                aria-hidden="true"
                width={942}
                height={447}
                priority
                className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
              />

              {/* Capa 4: Titular alto contraste WCAG AA sobre masa roja + etiqueta oscura legible en i18n */}
              <div className="absolute inset-x-[12%] bottom-[26%] top-[18%] z-10 flex items-center justify-center">
                <div className="flex max-w-full flex-col items-start">
                  <h1 className="text-balance font-[family-name:var(--font-gang)] text-[clamp(1.2rem,4.4vw,1.9rem)] font-normal uppercase leading-[1.04] tracking-[0.04em] text-[var(--color-primary-foreground)] drop-shadow-[0_2px_4px_rgba(0,0,0,0.48)]">
                    <span className="sr-only">{tenant.name} — </span>
                    {fullSlogan}
                  </h1>
                  <p className="mt-1.5 inline-flex max-w-full items-center rounded-[var(--radius-sm)] bg-[var(--hero-stage-bg)]/85 px-2.5 py-0.5 font-[var(--font-heading)] text-[11px] font-extrabold uppercase leading-snug tracking-[0.14em] text-white shadow-sm sm:text-xs">
                    {t('catalog.welcomeBrandSub', { brand: tenant.name })}
                  </p>
                </div>
              </div>
            </div>

            {/* Estado operativo, horario y contexto de despacho/retiro */}
            <div
              id="brand-schedule-badge"
              role="status"
              aria-live="polite"
              className="flex w-full max-w-md flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-white/10 bg-white/[0.04] px-4 py-2.5 backdrop-blur-xs md:w-auto md:max-w-none md:items-end"
            >
              <div className="flex flex-wrap items-center justify-center gap-2.5 md:justify-end">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-extrabold uppercase leading-none tracking-wider"
                  style={
                    scheduleBadge.isOpen
                      ? {
                          color: 'var(--hero-status-open)',
                          backgroundColor: 'var(--hero-status-open-bg)',
                          borderColor: 'var(--hero-status-open-border)'
                        }
                      : {
                          color: 'var(--hero-status-closed)',
                          backgroundColor: 'var(--hero-status-closed-bg)',
                          borderColor: 'var(--hero-status-closed-border)'
                        }
                  }
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: scheduleBadge.isOpen
                        ? 'var(--hero-status-open)'
                        : 'var(--hero-status-closed)'
                    }}
                  />
                  {scheduleBadge.title}
                </span>

                <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-white/90 tabular-nums sm:text-[13px]">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-white/70" aria-hidden="true" />
                  <span>{scheduleBadge.subtitle}</span>
                </span>
              </div>

              {(activeBranchLabel || baseDeliveryFee > 0 || deliveryMode === 'PICKUP') && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-medium text-white/80 md:justify-end">
                  {activeBranchLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-white/10 bg-white/[0.06] px-2 py-0.5 text-white/90">
                      <Store className="h-3 w-3 shrink-0 text-white/70" aria-hidden="true" />
                      <span>
                        {t('nav.branchLabel')}: {activeBranchLabel}
                      </span>
                    </span>
                  )}

                  {deliveryMode === 'PICKUP' ? (
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-white/10 bg-white/[0.06] px-2 py-0.5 text-white/90">
                      <Store className="h-3 w-3 shrink-0 text-white/70" aria-hidden="true" />
                      <span>{t('catalog.heroPickupFree')}</span>
                    </span>
                  ) : (
                    <>
                      {baseDeliveryFee > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-white/10 bg-white/[0.06] px-2 py-0.5 text-white/90 tabular-nums">
                          <Truck className="h-3 w-3 shrink-0 text-white/70" aria-hidden="true" />
                          <span>
                            {t('catalog.heroDeliveryFrom', {
                              fee: formatCurrency(baseDeliveryFee)
                            })}
                          </span>
                        </span>
                      )}

                      {selectedBranch && selectedBranch.deliveryMaxRadiusKm > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-white/10 bg-white/[0.06] px-2 py-0.5 text-white/85 tabular-nums">
                          <MapPin className="h-3 w-3 shrink-0 text-white/70" aria-hidden="true" />
                          <span>
                            {t('catalog.heroCoverageUpTo', {
                              km: selectedBranch.deliveryMaxRadiusKm
                            })}
                          </span>
                        </span>
                      )}

                      {showWeatherSurcharge && (
                        <span
                          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 font-semibold tabular-nums"
                          style={{
                            color: 'var(--hero-warning-text)',
                            backgroundColor: 'var(--hero-warning-bg)',
                            borderColor: 'var(--hero-warning-border)'
                          }}
                        >
                          <CloudRain className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {t('catalog.heroWeatherSurcharge', {
                              amount: formatCurrency(storeStatus.weatherSurchargeAmount)
                            })}
                          </span>
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. Hero Carousel */}
        {heroSlides.length > 0 && (
          <section className="relative z-10 mx-auto w-full max-w-[var(--container-max)] px-4 pb-6 sm:px-6 sm:pb-8">
            <div
              onMouseEnter={() => setIsHeroPaused(true)}
              onMouseLeave={() => setIsHeroPaused(false)}
              onFocus={() => setIsHeroPaused(true)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsHeroPaused(false);
                }
              }}
              onTouchStart={(e) => {
                touchStartXRef.current = e.changedTouches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const startX = touchStartXRef.current;
                touchStartXRef.current = null;
                if (startX === null || heroSlides.length <= 1) {
                  return;
                }
                const endX = e.changedTouches[0]?.clientX ?? startX;
                const deltaX = endX - startX;
                if (Math.abs(deltaX) > 45) {
                  goToSlide(currentSlide + (deltaX < 0 ? 1 : -1));
                }
              }}
              className="relative overflow-hidden rounded-[var(--radius-xl)] border border-white/15 bg-[#111514] shadow-[0_16px_44px_rgba(0,0,0,0.6)]"
            >
            <div className="relative min-h-[300px] sm:min-h-[350px] md:min-h-[390px] lg:min-h-[420px]">
              {heroSlides.map((slide, idx) => {
                const isActive = idx === currentSlide;
                const imgKey = `hero-${slide.id}`;
                const hasValidImage = Boolean(slide.imageUrl?.trim()) && !failedImages[imgKey];
                const badgeText =
                  typeof slide.optionsJson?.discountBadge === 'string' &&
                  slide.optionsJson.discountBadge.trim()
                    ? slide.optionsJson.discountBadge.trim()
                    : t('catalog.heroDefaultBadge');
                const oldPriceRaw = slide.optionsJson?.oldPrice;
                const oldPrice =
                  typeof oldPriceRaw === 'number' && oldPriceRaw > slide.price
                    ? oldPriceRaw
                    : null;

                return (
                  <div
                    key={slide.id}
                    inert={!isActive}
                    aria-hidden={!isActive}
                    className={`absolute inset-0 transition-opacity duration-500 ${
                      isActive ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0'
                    }`}
                  >
                    {hasValidImage ? (
                      <img
                        src={slide.imageUrl}
                        alt={slide.name}
                        loading={idx === 0 ? 'eager' : 'lazy'}
                        fetchPriority={idx === 0 ? 'high' : undefined}
                        onError={() => markImageFailed(imgKey)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#1c2123] text-white/40">
                        <UtensilsCrossed className="h-16 w-16" aria-hidden="true" />
                      </div>
                    )}

                    {/* Dark contrast scrim for light & dark mode legibility */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/20 md:bg-gradient-to-r md:from-black/90 md:via-black/55 md:to-black/15"
                    />

                    <div className="absolute inset-0 flex items-end p-5 pb-12 sm:p-8 sm:pb-14 md:items-center md:px-16 md:py-10">
                      <div className="max-w-lg space-y-2.5 text-white">
                        <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[var(--color-primary-foreground)] shadow-sm">
                          <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{badgeText}</span>
                        </span>

                        <h2 className="text-xl font-extrabold leading-tight sm:text-2xl md:text-3xl">
                          {slide.name}
                        </h2>

                        {slide.description && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-white/85 sm:text-sm">
                            {slide.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <div className="flex items-baseline gap-2">
                            {oldPrice && (
                              <span className="text-xs font-semibold text-white/70 line-through sm:text-sm">
                                {formatCurrency(oldPrice)}
                              </span>
                            )}
                            <span className="text-xl font-extrabold text-white sm:text-2xl">
                              {formatCurrency(slide.price)}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleProductClick(slide)}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-extrabold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
                          >
                            <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{t('catalog.heroCta')}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {heroSlides.length > 1 && (
              <>
                <button
                  id="hero-prev-btn"
                  type="button"
                  onClick={() => goToSlide(currentSlide - 1)}
                  aria-label={t('catalog.heroPrevSlide')}
                  className="absolute left-3 top-1/2 z-20 hidden min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-xs transition-colors hover:bg-black/80 md:inline-flex"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>

                <button
                  id="hero-next-btn"
                  type="button"
                  onClick={() => goToSlide(currentSlide + 1)}
                  aria-label={t('catalog.heroNextSlide')}
                  className="absolute right-3 top-1/2 z-20 hidden min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-xs transition-colors hover:bg-black/80 md:inline-flex"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>

                <div
                  id="hero-carousel-dots"
                  className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0"
                >
                  {heroSlides.map((slide, idx) => {
                    const isDotActive = idx === currentSlide;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => goToSlide(idx)}
                        aria-label={t('catalog.heroGoToSlide', { number: idx + 1 })}
                        aria-current={isDotActive ? 'true' : undefined}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center"
                      >
                        <span
                          className={`block h-2 rounded-full transition-all ${
                            isDotActive
                              ? 'w-6 bg-[var(--color-primary)]'
                              : 'w-2 bg-white/60 hover:bg-white'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>
      )}
      </div>

      {/* 3. Sticky #carta Category Bar & Search */}
      <div
        id="carta"
        ref={stickyBarRef}
        className="sticky top-[var(--header-height,69px)] z-30 scroll-mt-[var(--header-height,69px)] border-y border-[var(--border-color)] bg-[var(--bg-main)]/95 backdrop-blur-xs"
      >
        <div className="mx-auto flex max-w-[var(--container-max)] flex-col gap-2.5 px-4 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:gap-4">
          {/* Search Input */}
          <div className="relative w-full shrink-0 lg:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="catalog-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('catalog.searchPlaceholder')}
              aria-label={t('catalog.searchAriaLabel')}
              className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] pl-9 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label={t('catalog.searchClear')}
                className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Horizontal Category Tabs + Overflow Arrows */}
          {sortedCategories.length > 0 && (
            <div
              id="category-pills-wrap"
              className="relative flex min-w-0 flex-1 items-center gap-1"
            >
              {pillsHasOverflow && (
                <button
                  id="pills-arrow-prev"
                  type="button"
                  disabled={!pillsCanScrollLeft}
                  onClick={() => handlePillsArrow(-1)}
                  aria-label={t('catalog.prevCategories')}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              )}

              <div
                id="sticky-category-pills"
                ref={pillsTrackRef}
                role="navigation"
                aria-label={t('catalog.categoriesAriaLabel')}
                onScroll={updatePillsOverflow}
                className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {sortedCategories.map((cat, idx) => {
                  const isActive = activeCategorySlug === cat.slug;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-cat-pill={cat.slug}
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => scrollToCategorySection(cat.slug)}
                      onKeyDown={(e) => handlePillKeyDown(e, idx)}
                      className={`relative inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-xs transition-colors ${
                        isActive
                          ? 'border-[var(--color-primary)] font-extrabold text-[var(--color-primary-text)]'
                          : 'border-transparent font-semibold text-[var(--text-muted)] hover:border-[var(--border-color)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>

              {pillsHasOverflow && (
                <button
                  id="pills-arrow-next"
                  type="button"
                  disabled={!pillsCanScrollRight}
                  onClick={() => handlePillsArrow(1)}
                  aria-label={t('catalog.nextCategories')}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. Catalog Body (Skeleton / Error / Empty Search / Category Product Grids) */}
      <div className="mx-auto w-full max-w-[var(--container-max)] flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {isLoading && !catalog ? (
          <div
            aria-busy="true"
            aria-label={t('common.loading')}
            className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[560px]:gap-4 min-[960px]:grid-cols-3 min-[960px]:gap-5"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex animate-pulse flex-row overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] min-[560px]:flex-col"
              >
                <div className="h-28 w-28 shrink-0 bg-[var(--bg-elevated)] min-[560px]:h-48 min-[560px]:w-full" />
                <div className="flex flex-1 flex-col justify-between gap-3 p-3.5 sm:p-4">
                  <div className="space-y-2">
                    <div className="h-4 w-3/4 rounded bg-[var(--bg-elevated)]" />
                    <div className="h-3 w-full rounded bg-[var(--bg-elevated)]" />
                    <div className="h-3 w-2/3 rounded bg-[var(--bg-elevated)]" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <div className="h-5 w-20 rounded bg-[var(--bg-elevated)]" />
                    <div className="h-10 w-24 rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError && !catalog ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-bold text-[var(--text-main)]">{t('catalog.loadError')}</p>
            <button
              id="btn-retry-catalog"
              type="button"
              onClick={() => void fetchCatalog(selectedBranchId, false)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{t('common.retry')}</span>
            </button>
          </div>
        ) : categorySections.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-muted)]">
              <SearchX className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-base font-extrabold text-[var(--text-main)]">
              {normalizedSearch
                ? t('catalog.emptySearchTitle', { query: searchQuery.trim() })
                : t('catalog.emptyTitle')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {t('catalog.emptyDesc')}
            </p>
            {normalizedSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="mt-1 inline-flex min-h-[44px] items-center rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
              >
                {t('catalog.resetFilters')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-10">
            {categorySections.map(({ category, items }) => (
              <section
                key={category.id}
                id={`cat-${category.slug}`}
                className="scroll-mt-[var(--sticky-scroll-offset,148px)] space-y-4"
              >
                <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border-color)] pb-2">
                  <h2 className="text-lg font-extrabold tracking-tight text-[var(--text-main)] sm:text-xl">
                    {category.name}
                  </h2>
                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    {items.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[560px]:gap-4 min-[960px]:grid-cols-3 min-[960px]:gap-5">
                  {items.map((product) => {
                    const isSoldOut = !product.isAvailable;
                    const imgKey = `card-${product.id}`;
                    const hasValidImage =
                      Boolean(product.imageUrl?.trim()) && !failedImages[imgKey];
                    const discountBadge =
                      !isSoldOut &&
                      typeof product.optionsJson?.discountBadge === 'string' &&
                      product.optionsJson.discountBadge.trim()
                        ? product.optionsJson.discountBadge.trim()
                        : null;
                    const oldPriceRaw = product.optionsJson?.oldPrice;
                    const oldPrice =
                      typeof oldPriceRaw === 'number' && oldPriceRaw > product.price
                        ? oldPriceRaw
                        : null;

                    const recipe = resolveProductRecipeConfig(product, customBuilderActive);
                    const modifierGroupsCount = product.modifierGroups?.length ?? 0;
                    const isMultiRoll = customBuilderActive && recipe.mode === 'multi_roll';
                    const isCustomizable =
                      modifierGroupsCount > 0 ||
                      (customBuilderActive && recipe.mode !== 'direct');

                    const ctaLabel = isSoldOut
                      ? t('catalog.soldOut')
                      : isMultiRoll
                        ? t('catalog.buildPromo')
                        : isCustomizable
                          ? t('catalog.customize')
                          : t('catalog.directAdd');

                    return (
                      <article
                        key={product.id}
                        onClick={() => handleProductClick(product)}
                        className={`group flex cursor-pointer flex-row overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] transition-all min-[560px]:flex-col ${
                          isSoldOut
                            ? 'opacity-65'
                            : 'hover:-translate-y-0.5 hover:border-[var(--color-primary)]/50 hover:shadow-[var(--shadow-md)]'
                        }`}
                      >
                        {/* Thumbnail */}
                        <div className="relative w-28 shrink-0 overflow-hidden bg-[var(--bg-elevated)] min-[560px]:h-48 min-[560px]:w-full lg:h-52">
                          {hasValidImage ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              loading="lazy"
                              onError={() => markImageFailed(imgKey)}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full min-h-[112px] w-full items-center justify-center bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                              <UtensilsCrossed className="h-8 w-8 opacity-55" aria-hidden="true" />
                            </div>
                          )}

                          {isSoldOut ? (
                            <span className="absolute left-2 top-2 inline-flex items-center rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-xs">
                              {t('catalog.soldOutBadge')}
                            </span>
                          ) : discountBadge ? (
                            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[var(--color-primary-foreground)] shadow-xs">
                              <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{discountBadge}</span>
                            </span>
                          ) : null}
                        </div>

                        {/* Content */}
                        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-3.5 sm:p-4">
                          <div className="space-y-1">
                            <h3 className="line-clamp-2 text-sm font-extrabold leading-snug text-[var(--text-main)] sm:text-base">
                              {product.name}
                            </h3>
                            {product.description && (
                              <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                                {product.description}
                              </p>
                            )}
                            {modifierGroupsCount > 0 && (
                              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-primary-text)]">
                                <SlidersHorizontal className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {modifierGroupsCount === 1
                                    ? t('catalog.optionCountSingle')
                                    : t('catalog.optionCountPlural', {
                                        count: modifierGroupsCount
                                      })}
                                </span>
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-color)] pt-2.5">
                            <div className="flex flex-col tabular-nums">
                              {oldPrice && (
                                <span className="text-[11px] font-semibold text-[var(--text-muted)] line-through">
                                  {formatCurrency(oldPrice)}
                                </span>
                              )}
                              <span className="text-base font-extrabold text-[var(--text-main)]">
                                {formatCurrency(product.price)}
                              </span>
                            </div>

                            <button
                              type="button"
                              disabled={isSoldOut}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleProductClick(product);
                              }}
                              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-md)] px-3.5 text-xs font-extrabold transition-colors ${
                                isSoldOut
                                  ? 'cursor-not-allowed border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                  : 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-xs hover:bg-[var(--color-primary-hover)]'
                              }`}
                            >
                              {isSoldOut ? (
                                <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : isCustomizable || isMultiRoll ? (
                                <SlidersHorizontal
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{ctaLabel}</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Product Customization Modal (N:M Modifiers + Optional RollBuilder) */}
      <ProductCustomizeModal
        product={selectedProduct}
        catalogOptions={catalog?.catalogOptions ?? null}
        customBuilderEnabled={catalog?.customBuilderEnabled !== false}
        onClose={handleCloseModal}
      />
    </div>
  );
}
