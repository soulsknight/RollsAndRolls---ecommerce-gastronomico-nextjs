'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  Edit3,
  FolderPlus,
  Layers,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { catalogApi } from '@/lib/api/catalog';
import { ApiClientError } from '@/lib/api/client';
import type {
  CatalogOptionItemDto,
  CatalogOptionsDto,
  CategoryDto,
  ModifierGroupDto,
  ProductDto,
  ProductOptionsJson
} from '@/types/api';
import { useAdminShell } from './AdminContext';
import { ImageCropperModal } from './ImageCropperModal';
import {
  ModifierGroupsManager,
  ProductModifierAssignmentPicker
} from './ModifierGroupsEditor';
import { formatCLP } from './admin-labels';

type WorkspaceTab = 'catalog' | 'modifiers' | 'categories' | 'customBuilder';
type StockFilter = 'ALL' | 'AVAILABLE' | 'SOLDOUT';
type HeroFilter = 'ALL' | 'HERO' | 'REGULAR';

const DEFAULT_FALLBACK_IMAGE = '/assets/products/p15.jpg';

function resolveCurrentBranchAvailable(product: ProductDto): boolean {
  if (product.branchProduct) {
    return Boolean(product.branchProduct.isAvailable);
  }
  return Boolean(product.globalAvailable ?? product.isAvailable);
}

function isUnsafeImageUrlPreview(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) {
    return true;
  }
  if (/^data:/i.test(trimmed) || /^http:\/\//i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('//') || trimmed.includes('..')) {
    return true;
  }
  return false;
}

interface DeleteProductModalProps {
  product: ProductDto | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

function DeleteProductModal({
  product,
  isDeleting,
  onCancel,
  onConfirm
}: DeleteProductModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!product) {
      return;
    }
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 20);
    return () => {
      window.clearTimeout(timer);
      lastFocusedRef.current?.focus?.();
    };
  }, [product]);

  useEffect(() => {
    if (!product) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isDeleting) {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [product, isDeleting, onCancel]);

  if (!product) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDeleting) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 id={titleId} className="text-base font-bold text-[var(--text-main)]">
              Eliminar producto
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            aria-label="Cerrar diálogo"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 p-5 text-sm text-[var(--text-main)]">
          <p>
            ¿Seguro que deseas eliminar{' '}
            <span className="font-bold text-[var(--color-primary-text)]">{product.name}</span>?
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Si el producto ya fue incluido en pedidos históricos, el servidor lo archivará
            automáticamente como no disponible para conservar la trazabilidad contable.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] px-5 py-4">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={isDeleting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Eliminar producto</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductsView() {
  const { isTenantAdminUser, effectiveBranchId, branches } = useAdminShell();
  const { enabledModules } = useBootstrap();
  const { showToast } = useToast();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('catalog');
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroupDto[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptionsDto | null>(null);
  const [customBuilderEnabled, setCustomBuilderEnabled] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyProductIds, setBusyProductIds] = useState<Record<string, boolean>>({});
  const [branchPriceDrafts, setBranchPriceDrafts] = useState<Record<string, string>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [heroFilter, setHeroFilter] = useState<HeroFilter>('ALL');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodPriceStr, setProdPriceStr] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodDescription, setProdDescription] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodDiscountBadge, setProdDiscountBadge] = useState('');
  const [prodOldPriceStr, setProdOldPriceStr] = useState('');
  const [prodIsFeaturedSlide, setProdIsFeaturedSlide] = useState(false);
  const [prodAllowSwap, setProdAllowSwap] = useState(true);
  const [prodIsAvailable, setProdIsAvailable] = useState(true);
  const [prodModifierGroupIds, setProdModifierGroupIds] = useState<string[]>([]);
  const [prodSelectedFillingIds, setProdSelectedFillingIds] = useState<string[]>([]);
  const [prodSelectedAddonIds, setProdSelectedAddonIds] = useState<string[]>([]);
  const [prodFormError, setProdFormError] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [isCropperOpen, setIsCropperOpen] = useState(false);

  const [quickCatName, setQuickCatName] = useState('');
  const [isCreatingQuickCat, setIsCreatingQuickCat] = useState(false);

  const [catNameInput, setCatNameInput] = useState('');
  const [catSortInput, setCatSortInput] = useState('0');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catBusyId, setCatBusyId] = useState<string | null>(null);

  const [customOptionsDraft, setCustomOptionsDraft] = useState<CatalogOptionsDto>({
    proteins: [],
    wrappings: [],
    addons: [],
    modalCategories: []
  });
  const [newCbKind, setNewCbKind] = useState<'proteins' | 'wrappings' | 'addons'>('addons');
  const [newCbName, setNewCbName] = useState('');
  const [newCbPriceStr, setNewCbPriceStr] = useState('0');
  const [isSavingCustomOptions, setIsSavingCustomOptions] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ProductDto | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  const requestIdRef = useRef(0);
  const editorCardRef = useRef<HTMLElement | null>(null);

  const searchInputId = useId();
  const catFilterId = useId();
  const stockFilterId = useId();
  const heroFilterId = useId();
  const quickProductSelectId = useId();
  const prodNameId = useId();
  const prodPriceId = useId();
  const prodCatId = useId();
  const prodDescId = useId();
  const prodImageId = useId();
  const prodBadgeId = useId();
  const prodOldPriceId = useId();
  const quickCatNameId = useId();
  const catNameInputId = useId();
  const catSortInputId = useId();
  const newCbKindId = useId();
  const newCbNameId = useId();
  const newCbPriceId = useId();

  const isCustomBuilderActive = Boolean(
    customBuilderEnabled || enabledModules.customBuilder
  );

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === effectiveBranchId) ?? null,
    [branches, effectiveBranchId]
  );

  const fetchCatalogData = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setIsLoading(true);
    setLoadError(null);

    try {
      const [catalogRes, optionsRes] = await Promise.all([
        catalogApi.getCatalog(effectiveBranchId || undefined),
        catalogApi.getCatalogOptions()
      ]);

      if (reqId !== requestIdRef.current) {
        return;
      }

      const nextProducts = Array.isArray(catalogRes.products) ? catalogRes.products : [];
      const nextCategories = Array.isArray(catalogRes.categories) ? catalogRes.categories : [];
      const nextGroups = Array.isArray(optionsRes.modifierGroups)
        ? optionsRes.modifierGroups
        : [];
      const nextCustomOptions = optionsRes.catalogOptions ?? catalogRes.catalogOptions ?? null;

      setProducts(nextProducts);
      setCategories(nextCategories);
      setModifierGroups(nextGroups);
      setCatalogOptions(nextCustomOptions);
      setCustomBuilderEnabled(
        Boolean(optionsRes.customBuilderEnabled || catalogRes.customBuilderEnabled)
      );
      if (nextCustomOptions) {
        setCustomOptionsDraft({
          proteins: nextCustomOptions.proteins ?? [],
          wrappings: nextCustomOptions.wrappings ?? [],
          addons: nextCustomOptions.addons ?? [],
          modalCategories: nextCustomOptions.modalCategories ?? []
        });
      }

      const drafts: Record<string, string> = {};
      for (const product of nextProducts) {
        const custom = product.branchProduct?.customPrice;
        drafts[product.id] =
          typeof custom === 'number' && Number.isFinite(custom) ? String(custom) : '';
      }
      setBranchPriceDrafts(drafts);

      setProdCategoryId((prev) => {
        if (prev && nextCategories.some((c) => c.id === prev)) {
          return prev;
        }
        return nextCategories[0]?.id ?? '';
      });
    } catch (err) {
      if (reqId !== requestIdRef.current) {
        return;
      }
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setLoadError(msg);
    } finally {
      if (reqId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [effectiveBranchId, t]);

  useEffect(() => {
    void fetchCatalogData();
  }, [fetchCatalogData]);

  const kpis = useMemo(() => {
    const availableCount = products.filter((p) => p.isAvailable).length;
    const soldoutCount = products.length - availableCount;
    return {
      total: products.length,
      available: availableCount,
      soldout: soldoutCount
    };
  }, [products]);

  const soldOutProducts = useMemo(
    () => products.filter((p) => !p.isAvailable).slice(0, 10),
    [products]
  );

  const editingProduct = useMemo(
    () => products.find((p) => p.id === editingProductId) ?? null,
    [products, editingProductId]
  );

  const resetProductForm = useCallback(() => {
    setEditingProductId('');
    setProdName('');
    setProdPriceStr('');
    setProdCategoryId(categories[0]?.id ?? '');
    setProdDescription('');
    setProdImageUrl('');
    setProdDiscountBadge('');
    setProdOldPriceStr('');
    setProdIsFeaturedSlide(false);
    setProdAllowSwap(true);
    setProdIsAvailable(true);
    setProdModifierGroupIds([]);
    setProdSelectedFillingIds([]);
    setProdSelectedAddonIds([]);
    setProdFormError(null);
  }, [categories]);

  const loadProductIntoEditor = useCallback(
    (product: ProductDto, shouldScroll = true) => {
      setActiveTab('catalog');
      setIsEditorOpen(true);
      setEditingProductId(product.id);
      setProdName(product.name);
      setProdPriceStr(String(product.basePrice ?? product.price));
      setProdCategoryId(product.categoryId || categories[0]?.id || '');
      setProdDescription(product.description || '');
      setProdImageUrl(product.imageUrl || '');
      setProdDiscountBadge(product.optionsJson?.discountBadge ?? '');
      setProdOldPriceStr(
        typeof product.optionsJson?.oldPrice === 'number'
          ? String(product.optionsJson.oldPrice)
          : ''
      );
      setProdIsFeaturedSlide(Boolean(product.isFeaturedSlide));
      setProdAllowSwap(Boolean(product.allowIngredientSwap));
      setProdIsAvailable(Boolean(product.globalAvailable ?? product.isAvailable));

      const sortedGroupIds = [...(product.modifierGroups ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => item.groupId);
      setProdModifierGroupIds(sortedGroupIds);

      setProdSelectedFillingIds(
        (product.optionsJson?.fillings ?? []).map((item) => item.id).filter(Boolean)
      );
      setProdSelectedAddonIds(
        (product.optionsJson?.addons ?? []).map((item) => item.id).filter(Boolean)
      );
      setProdFormError(null);

      if (shouldScroll) {
        window.setTimeout(() => {
          editorCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 20);
      }
    },
    [categories]
  );

  const openNewProductEditor = () => {
    setActiveTab('catalog');
    setIsEditorOpen(true);
    resetProductForm();
    window.setTimeout(() => {
      editorCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 20);
  };

  const handleToggleAvailability = async (product: ProductDto, nextAvailable?: boolean) => {
    if (!isTenantAdminUser && effectiveBranchId && product.globalAvailable === false) {
      showToast(
        'Producto agotado a nivel global por Admin General. No puede activarse en esta sucursal.',
        'warning'
      );
      return;
    }

    const desired = nextAvailable ?? !product.isAvailable;
    setBusyProductIds((prev) => ({ ...prev, [product.id]: true }));
    try {
      await catalogApi.toggleProductAvailability(product.id, {
        isAvailable: desired,
        branchId: effectiveBranchId || null
      });
      showToast(
        desired
          ? `${product.name} activado.`
          : `${product.name} marcado como agotado.`,
        'info'
      );
      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyProductIds((prev) => ({ ...prev, [product.id]: false }));
    }
  };

  const handleSaveBranchCustomPrice = async (
    product: ProductDto,
    clearOverride = false
  ) => {
    if (!isTenantAdminUser || !effectiveBranchId) {
      return;
    }

    let customPricePayload: number | null = null;
    if (!clearOverride) {
      const raw = (branchPriceDrafts[product.id] ?? '').trim();
      if (raw !== '') {
        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
          showToast('El precio por sucursal debe ser un entero CLP mayor o igual a 0.', 'error');
          return;
        }
        customPricePayload = parsed;
      }
    }

    // CRITICAL: Always send explicit current branch availability so catalog.service.ts:798-803 never flips stock!
    const preservedBranchAvailable = resolveCurrentBranchAvailable(product);

    setBusyProductIds((prev) => ({ ...prev, [product.id]: true }));
    try {
      await catalogApi.toggleProductAvailability(product.id, {
        branchId: effectiveBranchId,
        isAvailable: preservedBranchAvailable,
        customPrice: customPricePayload
      });
      showToast(
        customPricePayload === null
          ? `Precio personalizado eliminado para ${product.name}.`
          : `Precio local actualizado (${formatCLP(customPricePayload)}) para ${product.name}.`,
        'success'
      );
      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setBusyProductIds((prev) => ({ ...prev, [product.id]: false }));
    }
  };

  const handleProductSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isTenantAdminUser) {
      return;
    }

    setProdFormError(null);

    const trimmedName = prodName.trim();
    if (!trimmedName || trimmedName.length > 150) {
      setProdFormError('El nombre del producto es obligatorio (1 a 150 caracteres).');
      return;
    }

    const parsedPrice = Number(prodPriceStr);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || !Number.isInteger(parsedPrice)) {
      setProdFormError('El precio base debe ser un número entero CLP mayor o igual a 0.');
      return;
    }

    if (!prodCategoryId) {
      setProdFormError('Selecciona o crea una categoría para el producto.');
      return;
    }

    const trimmedDescription = prodDescription.trim();
    if (trimmedDescription.length > 1000) {
      setProdFormError('La descripción no puede superar los 1000 caracteres.');
      return;
    }

    const trimmedImage = prodImageUrl.trim();
    if (trimmedImage) {
      if (isUnsafeImageUrlPreview(trimmedImage)) {
        setProdFormError(
          'La URL de imagen no es válida. Usa una ruta relativa /assets/... (sin //, .. ni espacios) o una URL segura https://...'
        );
        return;
      }
      if (!trimmedImage.startsWith('/') && !/^https:\/\//i.test(trimmedImage)) {
        setProdFormError('La imagen debe comenzar con / o con https://');
        return;
      }
    }

    const trimmedBadge = prodDiscountBadge.trim();
    if (trimmedBadge.length > 40) {
      setProdFormError('La etiqueta de descuento no puede superar 40 caracteres.');
      return;
    }

    let parsedOldPrice: number | null = null;
    if (prodOldPriceStr.trim() !== '') {
      const candidate = Number(prodOldPriceStr.trim());
      if (!Number.isFinite(candidate) || candidate < 0) {
        setProdFormError('El precio anterior debe ser un monto válido mayor o igual a 0.');
        return;
      }
      parsedOldPrice = Math.round(candidate);
    }

    const mergedOptionsJson: ProductOptionsJson = {
      ...(editingProduct?.optionsJson ?? {})
    };
    if (trimmedBadge) {
      mergedOptionsJson.discountBadge = trimmedBadge;
    } else {
      delete mergedOptionsJson.discountBadge;
    }
    if (parsedOldPrice !== null) {
      mergedOptionsJson.oldPrice = parsedOldPrice;
    } else {
      delete mergedOptionsJson.oldPrice;
    }

    if (isCustomBuilderActive && catalogOptions) {
      const fillingPool = [...(catalogOptions.proteins ?? []), ...(catalogOptions.wrappings ?? [])];
      const addonPool = catalogOptions.addons ?? [];
      mergedOptionsJson.fillings = fillingPool.filter((opt) =>
        prodSelectedFillingIds.includes(opt.id)
      );
      mergedOptionsJson.addons = addonPool.filter((opt) =>
        prodSelectedAddonIds.includes(opt.id)
      );
    }

    const hasOptionsKeys = Object.keys(mergedOptionsJson).length > 0;

    setIsSavingProduct(true);
    try {
      if (editingProductId) {
        await catalogApi.updateProduct(editingProductId, {
          categoryId: prodCategoryId,
          name: trimmedName,
          description: trimmedDescription,
          price: parsedPrice,
          imageUrl: trimmedImage || DEFAULT_FALLBACK_IMAGE,
          isFeaturedSlide: prodIsFeaturedSlide,
          isAvailable: prodIsAvailable,
          allowIngredientSwap: prodAllowSwap,
          discountBadge: trimmedBadge || null,
          oldPrice: parsedOldPrice,
          optionsJson: hasOptionsKeys ? mergedOptionsJson : null,
          modifierGroupIds: prodModifierGroupIds
        });
        showToast('Producto maestro actualizado.', 'success');
      } else {
        const res = await catalogApi.createProduct({
          categoryId: prodCategoryId,
          name: trimmedName,
          description: trimmedDescription,
          price: parsedPrice,
          imageUrl: trimmedImage || undefined,
          isFeaturedSlide: prodIsFeaturedSlide,
          isAvailable: prodIsAvailable,
          allowIngredientSwap: prodAllowSwap,
          discountBadge: trimmedBadge || null,
          oldPrice: parsedOldPrice,
          optionsJson: hasOptionsKeys ? mergedOptionsJson : null,
          modifierGroupIds: prodModifierGroupIds
        });
        showToast('Producto creado correctamente.', 'success');
        if (res.product?.id) {
          setEditingProductId(res.product.id);
        }
      }

      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setProdFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!deleteTarget || !isTenantAdminUser) {
      return;
    }
    setIsDeletingProduct(true);
    try {
      const res = await catalogApi.deleteProduct(deleteTarget.id);
      if (res.archived) {
        showToast(
          'Producto archivado como agotado porque tiene pedidos históricos asociados.',
          'warning'
        );
      } else {
        showToast(`Producto "${deleteTarget.name}" eliminado.`, 'info');
      }
      if (editingProductId === deleteTarget.id) {
        resetProductForm();
      }
      setDeleteTarget(null);
      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  const handleQuickCreateCategory = async () => {
    const trimmed = quickCatName.trim();
    if (!trimmed) {
      return;
    }
    setIsCreatingQuickCat(true);
    try {
      const res = await catalogApi.createCategory({ name: trimmed });
      setQuickCatName('');
      showToast(`Categoría "${res.category.name}" creada.`, 'success');
      await fetchCatalogData();
      setProdCategoryId(res.category.id);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsCreatingQuickCat(false);
    }
  };

  const handleCategorySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = catNameInput.trim();
    if (!trimmed || trimmed.length > 120) {
      showToast('El nombre de la categoría debe tener entre 1 y 120 caracteres.', 'error');
      return;
    }
    const sortOrder = Number(catSortInput || '0');
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      showToast('El orden debe ser un entero mayor o igual a 0.', 'error');
      return;
    }

    setCatBusyId(editingCatId ?? 'NEW');
    try {
      if (editingCatId) {
        await catalogApi.updateCategory(editingCatId, { name: trimmed, sortOrder });
        showToast('Categoría actualizada.', 'success');
      } else {
        await catalogApi.createCategory({ name: trimmed, sortOrder });
        showToast('Categoría creada.', 'success');
      }
      setEditingCatId(null);
      setCatNameInput('');
      setCatSortInput('0');
      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setCatBusyId(null);
    }
  };

  const handleDeleteCategory = async (category: CategoryDto) => {
    setCatBusyId(category.id);
    try {
      await catalogApi.deleteCategory(category.id);
      if (editingCatId === category.id) {
        setEditingCatId(null);
        setCatNameInput('');
        setCatSortInput('0');
      }
      showToast(`Categoría "${category.name}" eliminada.`, 'info');
      await fetchCatalogData();
    } catch (err) {
      let msg = t('common.errorGeneric');
      if (err instanceof ApiClientError) {
        if (err.code === 'CATEGORY_HAS_PRODUCTS') {
          msg =
            'No puedes eliminar esta categoría porque aún tiene productos asignados. Reasígnalos primero.';
        } else {
          msg = err.message;
        }
      }
      showToast(msg, 'error');
    } finally {
      setCatBusyId(null);
    }
  };

  const handleAddCustomBuilderItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newCbName.trim();
    if (!trimmed) {
      return;
    }
    const price = Math.max(0, Math.round(Number(newCbPriceStr) || 0));
    const newItem: CatalogOptionItemDto = {
      id: `${newCbKind}-${Date.now()}`,
      name: trimmed,
      price
    };
    setCustomOptionsDraft((prev) => ({
      ...prev,
      [newCbKind]: [...prev[newCbKind], newItem]
    }));
    setNewCbName('');
    setNewCbPriceStr('0');
  };

  const handleRemoveCustomBuilderItem = (
    kind: 'proteins' | 'wrappings' | 'addons',
    id: string
  ) => {
    setCustomOptionsDraft((prev) => ({
      ...prev,
      [kind]: prev[kind].filter((item) => item.id !== id)
    }));
  };

  const handleSaveCustomBuilderOptions = async () => {
    setIsSavingCustomOptions(true);
    try {
      await catalogApi.updateCatalogOptions({
        catalogOptions: customOptionsDraft,
        syncProducts: true,
        applyNewAddonsToAll: false
      });
      showToast('Opciones de Custom Builder guardadas.', 'success');
      await fetchCatalogData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsSavingCustomOptions(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (query) {
        const badge = p.optionsJson?.discountBadge ?? '';
        const catName = p.category?.name ?? '';
        const haystack = `${p.name} ${p.description} ${catName} ${badge}`.toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      if (categoryFilter !== 'ALL' && p.categoryId !== categoryFilter) {
        return false;
      }
      if (stockFilter === 'AVAILABLE' && !p.isAvailable) {
        return false;
      }
      if (stockFilter === 'SOLDOUT' && p.isAvailable) {
        return false;
      }
      if (heroFilter === 'HERO' && !p.isFeaturedSlide) {
        return false;
      }
      if (heroFilter === 'REGULAR' && p.isFeaturedSlide) {
        return false;
      }
      return true;
    });
  }, [products, searchQuery, categoryFilter, stockFilter, heroFilter]);

  const scopeLabel = activeBranch
    ? `Stock y precios en sucursal ${activeBranch.commune}`
    : 'Catálogo Maestro Global';

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Catálogo de Productos y Modificadores
              </h2>
            </div>
            <p className="text-sm text-[var(--text-muted)]">{scopeLabel}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isTenantAdminUser && (
              <button
                type="button"
                onClick={openNewProductEditor}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nuevo Producto</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchCatalogData()}
              disabled={isLoading}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-main)] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        <div
          className={`mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 ${
            isTenantAdminUser ? 'lg:grid-cols-4' : ''
          }`}
        >
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Productos Totales</p>
            <p className="mt-1 text-2xl font-bold text-[var(--text-main)]">{kpis.total}</p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Disponibles</p>
            <p className="mt-1 text-2xl font-bold text-[var(--color-success)]">
              {kpis.available}
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Agotados</p>
            <p className="mt-1 text-2xl font-bold text-[var(--color-danger)]">{kpis.soldout}</p>
          </div>

          {isTenantAdminUser && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Categorías / Grupos Mod.
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--color-primary-text)]">
                {categories.length} / {modifierGroups.length}
              </p>
            </div>
          )}
        </div>
      </section>

      {soldOutProducts.length > 0 && (
        <section className="rounded-[var(--radius-lg)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--color-warning)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Reposición rápida: {kpis.soldout} producto(s) agotado(s)
                {kpis.soldout > 10 ? ' (mostrando primeros 10)' : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {soldOutProducts.map((product) => {
              const blockedByGlobal = Boolean(
                !isTenantAdminUser && effectiveBranchId && product.globalAvailable === false
              );
              const isBusy = Boolean(busyProductIds[product.id]);

              return (
                <div
                  key={product.id}
                  className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-[var(--text-main)]">{product.name}</span>
                  {blockedByGlobal ? (
                    <span
                      title="Agotado a nivel global por Admin General"
                      className="rounded-[var(--radius-full)] bg-[var(--color-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]"
                    >
                      Agotado global
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleToggleAvailability(product, true)}
                      disabled={isBusy}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--color-success)] px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Activar</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isTenantAdminUser && (
        <div
          role="tablist"
          aria-label="Secciones de administración de catálogo"
          className="flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-sm)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'catalog'}
            onClick={() => setActiveTab('catalog')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] px-4 text-sm font-semibold transition-colors ${
              activeTab === 'catalog'
                ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Package className="h-4 w-4" aria-hidden="true" />
            <span>Productos y Editor</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'modifiers'}
            onClick={() => setActiveTab('modifiers')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] px-4 text-sm font-semibold transition-colors ${
              activeTab === 'modifiers'
                ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            <span>Grupos de Modificadores ({modifierGroups.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'categories'}
            onClick={() => setActiveTab('categories')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] px-4 text-sm font-semibold transition-colors ${
              activeTab === 'categories'
                ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Tag className="h-4 w-4" aria-hidden="true" />
            <span>Categorías ({categories.length})</span>
          </button>

          {isCustomBuilderActive && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'customBuilder'}
              onClick={() => setActiveTab('customBuilder')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] px-4 text-sm font-semibold transition-colors ${
                activeTab === 'customBuilder'
                  ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                  : 'text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Opciones Custom Builder</span>
            </button>
          )}
        </div>
      )}

      {isTenantAdminUser && activeTab === 'modifiers' && (
        <ModifierGroupsManager onChanged={fetchCatalogData} />
      )}

      {isTenantAdminUser && activeTab === 'categories' && (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex items-center gap-2 border-b border-[var(--border-color)] pb-4">
            <Tag className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
            <div>
              <h3 className="text-base font-bold text-[var(--text-main)]">
                Gestión de Categorías
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Organiza las secciones visibles de la carta. No se pueden eliminar categorías con
                productos asignados.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleCategorySubmit}
            className="mb-5 grid grid-cols-1 items-end gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:grid-cols-12"
            noValidate
          >
            <div className="sm:col-span-6">
              <label
                htmlFor={catNameInputId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                {editingCatId ? 'Editar nombre de categoría *' : 'Nueva categoría *'}
              </label>
              <input
                id={catNameInputId}
                type="text"
                value={catNameInput}
                onChange={(e) => setCatNameInput(e.target.value)}
                maxLength={120}
                placeholder="Ej: Hand Rolls, Promociones, Bebidas"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor={catSortInputId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Orden
              </label>
              <input
                id={catSortInputId}
                type="number"
                min={0}
                step={1}
                value={catSortInput}
                onChange={(e) => setCatSortInput(e.target.value)}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div className="flex flex-wrap gap-2 sm:col-span-4">
              <button
                type="submit"
                disabled={catBusyId !== null}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {catBusyId === (editingCatId ?? 'NEW') ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{editingCatId ? 'Actualizar' : 'Crear Categoría'}</span>
              </button>

              {editingCatId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatNameInput('');
                    setCatSortInput('0');
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)]"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {categories.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No hay categorías creadas.</p>
          ) : (
            <div className="space-y-2">
              {categories.map((cat) => {
                const count = products.filter((p) => p.categoryId === cat.id).length;
                const isBusy = catBusyId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-4 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-bold text-[var(--text-main)]">{cat.name}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Slug: {cat.slug} · Orden: {cat.sortOrder} · {count} producto(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatId(cat.id);
                          setCatNameInput(cat.name);
                          setCatSortInput(String(cat.sortOrder ?? 0));
                        }}
                        disabled={isBusy}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(cat)}
                        disabled={isBusy}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)] disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {isTenantAdminUser && activeTab === 'customBuilder' && isCustomBuilderActive && (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-4">
            <div>
              <h3 className="text-base font-bold text-[var(--text-main)]">
                Opciones Globales de Custom Builder
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Configura proteínas, envolturas y agregados legacy disponibles para productos con
                armado personalizado.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveCustomBuilderOptions()}
              disabled={isSavingCustomOptions}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isSavingCustomOptions ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Guardar Opciones Custom Builder</span>
            </button>
          </div>

          <form
            onSubmit={handleAddCustomBuilderItem}
            className="mb-5 grid grid-cols-1 items-end gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4 sm:grid-cols-12"
            noValidate
          >
            <div className="sm:col-span-3">
              <label
                htmlFor={newCbKindId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Lista destino
              </label>
              <select
                id={newCbKindId}
                value={newCbKind}
                onChange={(e) =>
                  setNewCbKind(e.target.value as 'proteins' | 'wrappings' | 'addons')
                }
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              >
                <option value="proteins">Proteínas / Rellenos</option>
                <option value="wrappings">Envolturas</option>
                <option value="addons">Agregados / Extras</option>
              </select>
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor={newCbNameId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Nombre de opción
              </label>
              <input
                id={newCbNameId}
                type="text"
                value={newCbName}
                onChange={(e) => setNewCbName(e.target.value)}
                placeholder="Ej: Palta, Tempura, Soya dulce"
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor={newCbPriceId}
                className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
              >
                Precio ($ CLP)
              </label>
              <input
                id={newCbPriceId}
                type="number"
                min={0}
                step={50}
                value={newCbPriceStr}
                onChange={(e) => setNewCbPriceStr(e.target.value)}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary)]/10"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Añadir</span>
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(
              [
                { key: 'proteins', title: 'Proteínas / Rellenos' },
                { key: 'wrappings', title: 'Envolturas' },
                { key: 'addons', title: 'Agregados / Extras' }
              ] as const
            ).map((group) => (
              <div
                key={group.key}
                className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5"
              >
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  {group.title} ({customOptionsDraft[group.key].length})
                </h4>
                <div className="space-y-1.5">
                  {customOptionsDraft[group.key].map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-[var(--text-main)]">
                        {item.name} ({formatCLP(item.price)})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomBuilderItem(group.key, item.id)}
                        aria-label={`Quitar ${item.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {(!isTenantAdminUser || activeTab === 'catalog') && (
        <>
          {isTenantAdminUser && (
            <section
              ref={editorCardRef}
              className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]"
            >
              <button
                type="button"
                onClick={() => setIsEditorOpen((prev) => !prev)}
                aria-expanded={isEditorOpen}
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-[var(--bg-elevated)]/60"
              >
                <div>
                  <h3 className="text-base font-bold text-[var(--text-main)]">
                    {editingProductId
                      ? `Editando Producto Maestro: ${prodName || editingProduct?.name || ''}`
                      : 'Editor de Producto Maestro (Crear / Editar)'}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Administra ficha, imagen recortada, grupos de modificadores y visibilidad Hero.
                  </p>
                </div>
                {isEditorOpen ? (
                  <ChevronUp className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </button>

              {isEditorOpen && (
                <div className="space-y-5 border-t border-[var(--border-color)] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <label htmlFor={quickProductSelectId} className="sr-only">
                        Seleccionar producto maestro
                      </label>
                      <select
                        id={quickProductSelectId}
                        value={editingProductId}
                        onChange={(e) => {
                          const id = e.target.value;
                          if (!id) {
                            resetProductForm();
                            return;
                          }
                          const found = products.find((p) => p.id === id);
                          if (found) {
                            loadProductIntoEditor(found, false);
                          }
                        }}
                        className="min-h-[44px] min-w-[220px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                      >
                        <option value="">+ Crear nuevo producto maestro</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {formatCLP(p.basePrice ?? p.price)}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={resetProductForm}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Nuevo</span>
                      </button>

                      {editingProduct && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(editingProduct)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>Eliminar</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <form onSubmit={handleProductSubmit} className="space-y-5" noValidate>
                    {prodFormError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{prodFormError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                      <div className="space-y-3 lg:col-span-4">
                        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)]">
                          <img
                            src={prodImageUrl.trim() || DEFAULT_FALLBACK_IMAGE}
                            alt={prodName || 'Vista previa del producto'}
                            className="aspect-[16/10] w-full object-cover"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsCropperOpen(true)}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/45 bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--color-primary-text)] transition-colors hover:bg-[var(--color-primary)]/10"
                        >
                          <Crop className="h-4 w-4" aria-hidden="true" />
                          <span>Recortar y Subir Imagen</span>
                        </button>

                        <div>
                          <label
                            htmlFor={prodImageId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            URL / Ruta de Imagen
                          </label>
                          <input
                            id={prodImageId}
                            type="text"
                            value={prodImageUrl}
                            onChange={(e) => setProdImageUrl(e.target.value)}
                            disabled={isSavingProduct}
                            placeholder="/assets/products/roll.jpg o https://..."
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                          />
                          {isUnsafeImageUrlPreview(prodImageUrl) && (
                            <p className="mt-1 text-xs font-medium text-[var(--color-danger)]">
                              El servidor rechaza URLs http://, data:, //, .. o espacios. Usa una
                              ruta /assets/... o https://...
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="space-y-4 lg:col-span-8">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={prodNameId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Nombre del Producto *
                            </label>
                            <input
                              id={prodNameId}
                              type="text"
                              value={prodName}
                              onChange={(e) => setProdName(e.target.value)}
                              maxLength={150}
                              required
                              disabled={isSavingProduct}
                              placeholder="Ej: Acevichado Roll 10 piezas"
                              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={prodPriceId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Precio Base ($ CLP) *
                            </label>
                            <input
                              id={prodPriceId}
                              type="number"
                              min={0}
                              step={100}
                              value={prodPriceStr}
                              onChange={(e) => setProdPriceStr(e.target.value)}
                              required
                              disabled={isSavingProduct}
                              placeholder="7990"
                              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={prodCatId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Categoría *
                            </label>
                            <select
                              id={prodCatId}
                              value={prodCategoryId}
                              onChange={(e) => setProdCategoryId(e.target.value)}
                              disabled={isSavingProduct}
                              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                            >
                              {categories.length === 0 ? (
                                <option value="">Sin categorías</option>
                              ) : (
                                categories.map((cat) => (
                                  <option key={cat.id} value={cat.id}>
                                    {cat.name}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor={quickCatNameId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Crear categoría rápida
                            </label>
                            <div className="flex gap-2">
                              <input
                                id={quickCatNameId}
                                type="text"
                                value={quickCatName}
                                onChange={(e) => setQuickCatName(e.target.value)}
                                maxLength={120}
                                placeholder="Nueva categoría..."
                                className="min-h-[44px] flex-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                              />
                              <button
                                type="button"
                                onClick={() => void handleQuickCreateCategory()}
                                disabled={isCreatingQuickCat || !quickCatName.trim()}
                                aria-label="Crear categoría rápida"
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-main)] disabled:opacity-50"
                              >
                                {isCreatingQuickCat ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : (
                                  <FolderPlus className="h-4 w-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor={prodDescId}
                            className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                          >
                            Descripción
                          </label>
                          <textarea
                            id={prodDescId}
                            rows={2}
                            value={prodDescription}
                            onChange={(e) => setProdDescription(e.target.value)}
                            maxLength={1000}
                            disabled={isSavingProduct}
                            placeholder="Ingredientes, piezas incluidas, detalles..."
                            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-sm text-[var(--text-main)]"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={prodBadgeId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Etiqueta Promocional (ej: 20% OFF)
                            </label>
                            <input
                              id={prodBadgeId}
                              type="text"
                              value={prodDiscountBadge}
                              onChange={(e) => setProdDiscountBadge(e.target.value)}
                              maxLength={40}
                              disabled={isSavingProduct}
                              placeholder="Opcional"
                              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={prodOldPriceId}
                              className="mb-1 block text-xs font-semibold text-[var(--text-main)]"
                            >
                              Precio Anterior Tachado ($ CLP)
                            </label>
                            <input
                              id={prodOldPriceId}
                              type="number"
                              min={0}
                              step={100}
                              value={prodOldPriceStr}
                              onChange={(e) => setProdOldPriceStr(e.target.value)}
                              disabled={isSavingProduct}
                              placeholder="Opcional"
                              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-4">
                          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-main)]">
                            <input
                              type="checkbox"
                              checked={prodIsAvailable}
                              onChange={(e) => setProdIsAvailable(e.target.checked)}
                              disabled={isSavingProduct}
                              className="h-4 w-4 rounded accent-[var(--color-primary)]"
                            />
                            <span>Disponible globalmente</span>
                          </label>

                          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-main)]">
                            <input
                              type="checkbox"
                              checked={prodIsFeaturedSlide}
                              onChange={(e) => setProdIsFeaturedSlide(e.target.checked)}
                              disabled={isSavingProduct}
                              className="h-4 w-4 rounded accent-[var(--color-primary)]"
                            />
                            <span>Destacar en Carrusel Hero</span>
                          </label>

                          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-main)]">
                            <input
                              type="checkbox"
                              checked={prodAllowSwap}
                              onChange={(e) => setProdAllowSwap(e.target.checked)}
                              disabled={isSavingProduct}
                              className="h-4 w-4 rounded accent-[var(--color-primary)]"
                            />
                            <span>Permitir cambio de ingredientes</span>
                          </label>
                        </div>

                        <ProductModifierAssignmentPicker
                          modifierGroups={modifierGroups}
                          selectedGroupIds={prodModifierGroupIds}
                          onChangeSelectedGroupIds={setProdModifierGroupIds}
                          productId={editingProductId || null}
                          onApplied={fetchCatalogData}
                          disabled={isSavingProduct}
                        />

                        {isCustomBuilderActive && catalogOptions && (
                          <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5">
                            <p className="text-xs font-bold text-[var(--text-main)]">
                              Opciones Legacy Custom Builder (Modal)
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <p className="mb-1.5 text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                                  Rellenos / Envolturas
                                </p>
                                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                                  {[
                                    ...(catalogOptions.proteins ?? []),
                                    ...(catalogOptions.wrappings ?? [])
                                  ].map((opt) => (
                                    <label
                                      key={opt.id}
                                      className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-main)]"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={prodSelectedFillingIds.includes(opt.id)}
                                        onChange={() =>
                                          setProdSelectedFillingIds((prev) =>
                                            prev.includes(opt.id)
                                              ? prev.filter((id) => id !== opt.id)
                                              : [...prev, opt.id]
                                          )
                                        }
                                        className="h-4 w-4 rounded accent-[var(--color-primary)]"
                                      />
                                      <span>{opt.name}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>

                              <div>
                                <p className="mb-1.5 text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                                  Agregados / Extras
                                </p>
                                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                                  {(catalogOptions.addons ?? []).map((opt) => (
                                    <label
                                      key={opt.id}
                                      className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-main)]"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={prodSelectedAddonIds.includes(opt.id)}
                                        onChange={() =>
                                          setProdSelectedAddonIds((prev) =>
                                            prev.includes(opt.id)
                                              ? prev.filter((id) => id !== opt.id)
                                              : [...prev, opt.id]
                                          )
                                        }
                                        className="h-4 w-4 rounded accent-[var(--color-primary)]"
                                      />
                                      <span>
                                        {opt.name} ({formatCLP(opt.price)})
                                      </span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-4">
                      {editingProductId && (
                        <button
                          type="button"
                          onClick={resetProductForm}
                          disabled={isSavingProduct}
                          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          Cancelar edición
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={isSavingProduct}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                      >
                        {isSavingProduct ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {editingProductId ? 'Guardar Cambios' : 'Crear Producto Maestro'}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  Listado de Productos ({filteredProducts.length})
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {effectiveBranchId
                    ? 'Los cambios de disponibilidad aplican a la sucursal seleccionada.'
                    : 'Vista global del catálogo maestro.'}
                </p>
              </div>

              <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                <div className="relative min-w-[200px]">
                  <label htmlFor={searchInputId} className="sr-only">
                    Buscar producto
                  </label>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={searchInputId}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar producto o categoría..."
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-3 text-sm text-[var(--text-main)]"
                  />
                </div>

                <div>
                  <label htmlFor={catFilterId} className="sr-only">
                    Filtrar por categoría
                  </label>
                  <select
                    id={catFilterId}
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  >
                    <option value="ALL">Todas las categorías</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={stockFilterId} className="sr-only">
                    Filtrar por stock
                  </label>
                  <select
                    id={stockFilterId}
                    value={stockFilter}
                    onChange={(e) => setStockFilter(e.target.value as StockFilter)}
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  >
                    <option value="ALL">Todo el stock</option>
                    <option value="AVAILABLE">Disponibles</option>
                    <option value="SOLDOUT">Agotados</option>
                  </select>
                </div>

                <div>
                  <label htmlFor={heroFilterId} className="sr-only">
                    Filtrar por destacados
                  </label>
                  <select
                    id={heroFilterId}
                    value={heroFilter}
                    onChange={(e) => setHeroFilter(e.target.value as HeroFilter)}
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  >
                    <option value="ALL">Todos (Hero y Carta)</option>
                    <option value="HERO">Solo Hero</option>
                    <option value="REGULAR">Solo Carta regular</option>
                  </select>
                </div>

                {(searchQuery ||
                  categoryFilter !== 'ALL' ||
                  stockFilter !== 'ALL' ||
                  heroFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setStockFilter('ALL');
                      setHeroFilter('ALL');
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-main)]"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>

            {loadError && (
              <div
                role="alert"
                className="mb-4 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
              >
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => void fetchCatalogData()}
                  className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                >
                  Reintentar
                </button>
              </div>
            )}

            {isLoading ? (
              <div className="space-y-2.5" role="status">
                <div className="h-16 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
                <div className="h-16 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
                <div className="h-16 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-8 text-center">
                <p className="text-sm font-semibold text-[var(--text-main)]">
                  No se encontraron productos para los filtros seleccionados.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-color)] text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
                      <th className="py-3 pr-3">Producto</th>
                      <th className="py-3 px-3">Categoría</th>
                      <th className="py-3 px-3">Precio</th>
                      <th className="py-3 px-3">Stock</th>
                      {isTenantAdminUser && <th className="py-3 pl-3 text-right">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {filteredProducts.map((product) => {
                      const isBusy = Boolean(busyProductIds[product.id]);
                      const blockedByGlobal = Boolean(
                        !isTenantAdminUser &&
                          effectiveBranchId &&
                          product.globalAvailable === false
                      );
                      const hasBranchOverride =
                        product.branchProduct?.customPrice !== null &&
                        product.branchProduct?.customPrice !== undefined;

                      return (
                        <tr key={product.id} className="align-middle">
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-3">
                              <img
                                src={product.imageUrl || DEFAULT_FALLBACK_IMAGE}
                                alt={product.name}
                                className="h-11 w-11 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-color)] object-cover"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[var(--text-main)]">
                                    {product.name}
                                  </span>
                                  {product.isFeaturedSlide && (
                                    <span className="rounded-[var(--radius-full)] bg-[var(--color-primary)]/12 px-2 py-0.5 text-[11px] font-bold text-[var(--color-primary-text)]">
                                      Hero
                                    </span>
                                  )}
                                  {product.optionsJson?.discountBadge && (
                                    <span className="rounded-[var(--radius-full)] bg-[var(--color-accent)]/20 px-2 py-0.5 text-[11px] font-bold text-[var(--color-accent-text)]">
                                      {product.optionsJson.discountBadge}
                                    </span>
                                  )}
                                  {effectiveBranchId && product.globalAvailable === false && (
                                    <span className="rounded-[var(--radius-full)] bg-[var(--color-danger-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-danger)]">
                                      Agotado Global
                                    </span>
                                  )}
                                </div>
                                {product.modifierGroups?.length > 0 && (
                                  <p className="text-xs text-[var(--text-muted)]">
                                    {product.modifierGroups.length} grupo(s) de modificadores
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-xs font-medium text-[var(--text-muted)]">
                            {product.category?.name || 'Carta'}
                          </td>

                          <td className="py-3 px-3">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[var(--text-main)]">
                                  {formatCLP(product.price)}
                                </span>
                                {hasBranchOverride &&
                                  typeof product.basePrice === 'number' &&
                                  product.basePrice !== product.price && (
                                    <span className="text-xs text-[var(--text-muted)] line-through">
                                      {formatCLP(product.basePrice)}
                                    </span>
                                  )}
                              </div>

                              {isTenantAdminUser && effectiveBranchId !== '' && (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step={100}
                                    aria-label={`Precio personalizado en sucursal para ${product.name}`}
                                    value={branchPriceDrafts[product.id] ?? ''}
                                    onChange={(e) =>
                                      setBranchPriceDrafts((prev) => ({
                                        ...prev,
                                        [product.id]: e.target.value
                                      }))
                                    }
                                    placeholder="Precio local"
                                    disabled={isBusy}
                                    className="min-h-[44px] w-28 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2 text-xs text-[var(--text-main)]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveBranchCustomPrice(product, false)}
                                    disabled={isBusy}
                                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-main)] disabled:opacity-50"
                                  >
                                    Fijar
                                  </button>
                                  {hasBranchOverride && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleSaveBranchCustomPrice(product, true)
                                      }
                                      disabled={isBusy}
                                      aria-label={`Quitar precio local de ${product.name}`}
                                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => void handleToggleAvailability(product)}
                              disabled={isBusy || blockedByGlobal}
                              title={
                                blockedByGlobal
                                  ? 'Agotado a nivel global por Admin General'
                                  : undefined
                              }
                              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] px-3.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                                product.isAvailable
                                  ? 'bg-[var(--color-success-bg)] text-[var(--color-success)] hover:opacity-85'
                                  : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)] hover:opacity-85'
                              }`}
                            >
                              {isBusy && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>{product.isAvailable ? 'Disponible' : 'Agotado'}</span>
                            </button>
                          </td>

                          {isTenantAdminUser && (
                            <td className="py-3 pl-3 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => loadProductIntoEditor(product, true)}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Editar</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(product)}
                                  aria-label={`Eliminar ${product.name}`}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-main)] text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)]"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {isTenantAdminUser && (
        <ImageCropperModal
          isOpen={isCropperOpen}
          initialImageUrl={prodImageUrl}
          productId={editingProductId || null}
          onClose={() => setIsCropperOpen(false)}
          onUploaded={(uploadedUrl) => {
            setProdImageUrl(uploadedUrl);
            if (editingProductId) {
              void fetchCatalogData();
            }
          }}
        />
      )}

      <DeleteProductModal
        product={deleteTarget}
        isDeleting={isDeletingProduct}
        onCancel={() => {
          if (!isDeletingProduct) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={handleConfirmDeleteProduct}
      />
    </div>
  );
}
