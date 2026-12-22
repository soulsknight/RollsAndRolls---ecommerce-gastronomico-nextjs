'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { catalogApi } from '@/lib/api/catalog';
import type {
  CartItem,
  CatalogOptionsDto,
  ProductDto,
  SelectedModifierSelection,
  SelectedOptionRef
} from '@/types/api';
import { useBranchLocation } from './BranchLocationProvider';
import { useI18n } from './I18nProvider';
import { useToast } from './ToastProvider';

export const CART_STORAGE_KEY = 'sushi1010_cart';
export const CATALOG_SESSION_KEY = 'sushi1010_catalog_session_v1';
const CATALOG_CACHE_TTL_MS = 15 * 60 * 1000;

export interface CartItemSummary {
  product: ProductDto | null;
  productName: string;
  imageUrl: string;
  unitPrice: number;
  lineTotal: number;
  detailLines: string[];
}

interface CartContextValue {
  items: CartItem[];
  totalCount: number;
  estimatedSubtotal: number;
  catalogProducts: ProductDto[];
  catalogOptions: CatalogOptionsDto | null;
  isCatalogLoaded: boolean;
  isCartOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (item: CartItem, customToast?: string) => void;
  replaceItems: (nextItems: CartItem[]) => void;
  updateQuantity: (index: number, quantity: number) => void;
  removeItem: (index: number) => void;
  clearCart: () => void;
  resolveItemSummary: (item: CartItem) => CartItemSummary;
  ensureCatalogLoaded: (branchIdOverride?: string | null) => Promise<void>;
  isHydrated: boolean;
}

const CartContext = createContext<CartContextValue | null>(null);

function normalizeOptionIds(refs?: Array<SelectedOptionRef | string>): string[] {
  if (!refs || refs.length === 0) {
    return [];
  }
  return refs
    .map((entry) => (typeof entry === 'string' ? entry : entry.id))
    .filter(Boolean)
    .sort();
}

export function buildCartItemSignature(item: CartItem): string {
  const modifiers = (item.selectedModifiers || [])
    .map((m) => `${m.groupId}:${m.optionId}`)
    .sort()
    .join('|');

  const rolls = (item.rollBreakdown || [])
    .map((r) => `${r.groupId}:${r.rollIndex}:${r.wrapping}:${r.protein}`)
    .sort()
    .join('|');

  const extras = (item.includedExtras || [])
    .map((e) => `${e.groupId}:${e.id}`)
    .sort()
    .join('|');

  const fillings = normalizeOptionIds(item.selectedFillings).join('|');
  const addons = normalizeOptionIds(item.selectedAddons).join('|');
  const notes = (item.notes || '').trim();

  return [item.productId, modifiers, rolls, extras, fillings, addons, notes].join('::');
}

function readStoredCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (entry): entry is CartItem =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as CartItem).productId === 'string' &&
        typeof (entry as CartItem).quantity === 'number' &&
        (entry as CartItem).quantity > 0
    );
  } catch {
    return [];
  }
}

function writeStoredCart(items: CartItem[]) {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent('sushi1010:cart-updated', { detail: { items } }));
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { selectedBranchId, isHydrated: isBranchHydrated } = useBranchLocation();
  const { showToast } = useToast();
  const { t } = useI18n();

  const [items, setItems] = useState<CartItem[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductDto[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptionsDto | null>(null);
  const [isCatalogLoaded, setIsCatalogLoaded] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const lastSyncedBranchRef = useRef<string | null | undefined>(undefined);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const tRef = useRef(t);
  tRef.current = t;

  const ensureCatalogLoaded = useCallback(
    async (branchIdOverride?: string | null) => {
      const targetBranch = branchIdOverride !== undefined ? branchIdOverride : selectedBranchId;
      const cacheKey = targetBranch || '__ALL__';

      try {
        const cachedRaw = window.sessionStorage.getItem(CATALOG_SESSION_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as {
            branchKey?: string;
            savedAt?: number;
            products?: ProductDto[];
            catalogOptions?: CatalogOptionsDto | null;
          };
          if (
            cached.branchKey === cacheKey &&
            typeof cached.savedAt === 'number' &&
            Date.now() - cached.savedAt < CATALOG_CACHE_TTL_MS &&
            Array.isArray(cached.products)
          ) {
            setCatalogProducts(cached.products);
            setCatalogOptions(cached.catalogOptions ?? null);
            setIsCatalogLoaded(true);
            return;
          }
        }
      } catch {
        // Ignore sessionStorage parse errors
      }

      try {
        const response = await catalogApi.getCatalog(targetBranch);
        setCatalogProducts(response.products);
        setCatalogOptions(response.catalogOptions);
        setIsCatalogLoaded(true);

        try {
          window.sessionStorage.setItem(
            CATALOG_SESSION_KEY,
            JSON.stringify({
              branchKey: cacheKey,
              savedAt: Date.now(),
              products: response.products,
              catalogOptions: response.catalogOptions
            })
          );
        } catch {
          // Ignore sessionStorage quota errors
        }
      } catch {
        // Keep existing catalog state if offline
      }
    },
    [selectedBranchId]
  );

  useEffect(() => {
    setItems(readStoredCart());
    setIsHydrated(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === CART_STORAGE_KEY) {
        setItems(readStoredCart());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!isBranchHydrated) {
      return;
    }

    const previousBranch = lastSyncedBranchRef.current;
    lastSyncedBranchRef.current = selectedBranchId;

    void (async () => {
      try {
        const response = await catalogApi.getCatalog(selectedBranchId);
        setCatalogProducts(response.products);
        setCatalogOptions(response.catalogOptions);
        setIsCatalogLoaded(true);

        try {
          window.sessionStorage.setItem(
            CATALOG_SESSION_KEY,
            JSON.stringify({
              branchKey: selectedBranchId || '__ALL__',
              savedAt: Date.now(),
              products: response.products,
              catalogOptions: response.catalogOptions
            })
          );
        } catch {
          // Ignore storage quota errors
        }

        if (previousBranch !== undefined && previousBranch !== selectedBranchId) {
          const productMap = new Map(response.products.map((p) => [p.id, p]));
          setItems((currentItems) => {
            if (currentItems.length === 0) {
              return currentItems;
            }
            const removedNames: string[] = [];
            const nextItems = currentItems.filter((item) => {
              const found = productMap.get(item.productId);
              if (!found || !found.isAvailable) {
                removedNames.push(found?.name || item.productId);
                return false;
              }
              return true;
            });
            if (removedNames.length > 0) {
              writeStoredCart(nextItems);
              const toastMessage = tRef.current('cart.itemRemovedUnavailable', {
                items: removedNames.join(', ')
              });
              window.setTimeout(() => {
                showToastRef.current(toastMessage, 'warning');
              }, 0);
              return nextItems;
            }
            return currentItems;
          });
        }
      } catch {
        // Offline fallback: do not clear cart
      }
    })();
  }, [isBranchHydrated, selectedBranchId]);

  const addItem = useCallback(
    (newItem: CartItem, customToast?: string) => {
      setItems((prev) => {
        const sig = buildCartItemSignature(newItem);
        const existingIdx = prev.findIndex((entry) => buildCartItemSignature(entry) === sig);
        let next: CartItem[];
        if (existingIdx >= 0) {
          next = prev.map((entry, idx) =>
            idx === existingIdx ? { ...entry, quantity: entry.quantity + newItem.quantity } : entry
          );
        } else {
          next = [...prev, newItem];
        }
        writeStoredCart(next);
        return next;
      });
      if (customToast) {
        showToast(customToast, 'success');
      }
    },
    [showToast]
  );

  const replaceItems = useCallback((nextItems: CartItem[]) => {
    setItems(nextItems);
    writeStoredCart(nextItems);
  }, []);

  const updateQuantity = useCallback((index: number, quantity: number) => {
    setItems((prev) => {
      const next =
        quantity <= 0
          ? prev.filter((_, idx) => idx !== index)
          : prev.map((entry, idx) => (idx === index ? { ...entry, quantity } : entry));
      writeStoredCart(next);
      return next;
    });
  }, []);

  const removeItem = useCallback((index: number) => {
    setItems((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      writeStoredCart(next);
      return next;
    });
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    writeStoredCart([]);
  }, []);

  const productLookup = useMemo(
    () => new Map(catalogProducts.map((product) => [product.id, product])),
    [catalogProducts]
  );

  const resolveItemSummary = useCallback(
    (item: CartItem): CartItemSummary => {
      const product = productLookup.get(item.productId) ?? null;
      const basePrice = product?.price ?? 0;

      const modifierDelta = (item.selectedModifiers || []).reduce(
        (sum, mod: SelectedModifierSelection) => sum + (Number(mod.priceDelta) || 0),
        0
      );

      const optionPriceLookup = new Map<string, { name: string; price: number }>();
      for (const list of [
        product?.optionsJson?.fillings || [],
        product?.optionsJson?.addons || [],
        catalogOptions?.proteins || [],
        catalogOptions?.wrappings || [],
        catalogOptions?.addons || []
      ]) {
        for (const opt of list) {
          optionPriceLookup.set(opt.id, { name: opt.name, price: Number(opt.price) || 0 });
        }
      }

      const resolveRefDelta = (refs?: Array<SelectedOptionRef | string>): number =>
        (refs || []).reduce((sum, ref) => {
          if (typeof ref === 'string') {
            return sum + (optionPriceLookup.get(ref)?.price ?? 0);
          }
          if (typeof ref.price === 'number') {
            return sum + ref.price;
          }
          return sum + (optionPriceLookup.get(ref.id)?.price ?? 0);
        }, 0);

      const fillingsDelta = resolveRefDelta(item.selectedFillings);
      const addonsDelta = resolveRefDelta(item.selectedAddons);
      const unitPrice = Math.max(0, basePrice + modifierDelta + fillingsDelta + addonsDelta);
      const lineTotal = unitPrice * item.quantity;

      const detailLines: string[] = [];

      if (item.selectedModifiers && item.selectedModifiers.length > 0) {
        for (const mod of item.selectedModifiers) {
          detailLines.push(
            mod.priceDelta > 0
              ? `${mod.groupName}: ${mod.optionName} (+$${mod.priceDelta.toLocaleString('es-CL')})`
              : `${mod.groupName}: ${mod.optionName}`
          );
        }
      }

      if (item.rollBreakdown && item.rollBreakdown.length > 0) {
        for (const roll of item.rollBreakdown) {
          const prefix = roll.shortLabel || roll.groupLabel || `Roll ${roll.rollIndex}`;
          const parts = [roll.wrapping, roll.protein].filter(Boolean).join(' · ');
          detailLines.push(`${prefix}: ${parts}`);
        }
      }

      if (item.includedExtras && item.includedExtras.length > 0) {
        detailLines.push(item.includedExtras.map((e) => e.name).join(', '));
      }

      const resolveRefNames = (refs?: Array<SelectedOptionRef | string>): string[] =>
        (refs || [])
          .map((ref) => {
            if (typeof ref === 'string') {
              return optionPriceLookup.get(ref)?.name || ref;
            }
            return ref.name || optionPriceLookup.get(ref.id)?.name || ref.id;
          })
          .filter(Boolean);

      const fillingNames = resolveRefNames(item.selectedFillings);
      if (fillingNames.length > 0) {
        detailLines.push(fillingNames.join(', '));
      }

      const addonNames = resolveRefNames(item.selectedAddons);
      if (addonNames.length > 0) {
        detailLines.push(addonNames.join(', '));
      }

      if (item.notes?.trim()) {
        detailLines.push(item.notes.trim());
      }

      return {
        product,
        productName: product?.name || 'Producto',
        imageUrl: product?.imageUrl || '/assets/logo.png',
        unitPrice,
        lineTotal,
        detailLines
      };
    },
    [catalogOptions, productLookup]
  );

  const totalCount = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);

  const estimatedSubtotal = useMemo(
    () => items.reduce((sum, item) => sum + resolveItemSummary(item).lineTotal, 0),
    [items, resolveItemSummary]
  );

  const openCart = useCallback(() => setIsCartOpen(true), []);
  const closeCart = useCallback(() => setIsCartOpen(false), []);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      totalCount,
      estimatedSubtotal,
      catalogProducts,
      catalogOptions,
      isCatalogLoaded,
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      replaceItems,
      updateQuantity,
      removeItem,
      clearCart,
      resolveItemSummary,
      ensureCatalogLoaded,
      isHydrated
    }),
    [
      items,
      totalCount,
      estimatedSubtotal,
      catalogProducts,
      catalogOptions,
      isCatalogLoaded,
      isCartOpen,
      openCart,
      closeCart,
      addItem,
      replaceItems,
      updateQuantity,
      removeItem,
      clearCart,
      resolveItemSummary,
      ensureCatalogLoaded,
      isHydrated
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider');
  }
  return ctx;
}
