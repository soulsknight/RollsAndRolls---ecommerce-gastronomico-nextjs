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
  CalendarClock,
  Info,
  Loader2,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Ticket,
  Trash2,
  UserCheck,
  X
} from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { CouponDto, DiscountType } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatCLP, formatSantiagoDate } from './admin-labels';

type CouponStatusFilter = 'ALL' | 'ACTIVE' | 'EXPIRED' | 'INACTIVE';
type CouponScopeFilter = 'ALL' | 'GLOBAL' | 'PERSONAL';

function isCouponExpired(coupon: CouponDto): boolean {
  if (!coupon.expiresAt) {
    return false;
  }
  const ts = new Date(coupon.expiresAt).getTime();
  return Number.isFinite(ts) && ts < Date.now();
}

function resolveCouponStatus(coupon: CouponDto): 'ACTIVE' | 'EXPIRED' | 'INACTIVE' {
  if (!coupon.isActive) {
    return 'INACTIVE';
  }
  if (isCouponExpired(coupon)) {
    return 'EXPIRED';
  }
  return 'ACTIVE';
}

interface DeleteCouponModalProps {
  coupon: CouponDto | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

function DeleteCouponModal({
  coupon,
  isDeleting,
  onCancel,
  onConfirm
}: DeleteCouponModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!coupon) {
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
  }, [coupon]);

  useEffect(() => {
    if (!coupon) {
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
  }, [coupon, isDeleting, onCancel]);

  if (!coupon) {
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
              Eliminar cupón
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

        <div className="space-y-3 p-5 text-sm text-[var(--text-main)]">
          <p>
            ¿Seguro que deseas eliminar el cupón{' '}
            <span className="font-mono font-bold text-[var(--color-primary-text)]">
              {coupon.code}
            </span>
            ?
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Los clientes dejarán de poder canjear este código en el checkout. Esta acción no se
            puede deshacer.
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
            <span>Eliminar cupón</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CouponsView() {
  const { isTenantAdminUser } = useAdminShell();
  const { showToast } = useToast();
  const { t } = useI18n();

  const [coupons, setCoupons] = useState<CouponDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<CouponStatusFilter>('ALL');
  const [scopeFilter, setScopeFilter] = useState<CouponScopeFilter>('ALL');

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('PERCENT');
  const [discountValue, setDiscountValue] = useState('15');
  const [description, setDescription] = useState('');
  const [minOrderAmount, setMinOrderAmount] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [expiresAtInput, setExpiresAtInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CouponDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const requestIdRef = useRef(0);

  const codeId = useId();
  const typeId = useId();
  const valueId = useId();
  const descId = useId();
  const minOrderId = useId();
  const maxUsesId = useId();
  const expiresId = useId();
  const searchId = useId();
  const statusFilterId = useId();
  const scopeFilterId = useId();

  const fetchCoupons = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await storeApi.getCoupons();
      if (reqId !== requestIdRef.current) {
        return;
      }
      setCoupons(Array.isArray(res.coupons) ? res.coupons : []);
    } catch (err) {
      if (reqId !== requestIdRef.current) {
        return;
      }
      const message =
        err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setLoadError(message);
    } finally {
      if (reqId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    void fetchCoupons();
  }, [fetchCoupons]);

  const filteredCoupons = useMemo(() => {
    const query = searchQuery.trim().toUpperCase();
    return coupons.filter((coupon) => {
      if (query) {
        const haystack = `${coupon.code} ${coupon.description ?? ''}`.toUpperCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }

      if (scopeFilter === 'GLOBAL' && coupon.assignedUserId !== null) {
        return false;
      }
      if (scopeFilter === 'PERSONAL' && coupon.assignedUserId === null) {
        return false;
      }

      if (statusFilter !== 'ALL' && resolveCouponStatus(coupon) !== statusFilter) {
        return false;
      }

      return true;
    });
  }, [coupons, searchQuery, scopeFilter, statusFilter]);

  const stats = useMemo(() => {
    const activeCount = coupons.filter((c) => resolveCouponStatus(c) === 'ACTIVE').length;
    const globalCount = coupons.filter((c) => c.assignedUserId === null).length;
    const personalCount = coupons.length - globalCount;
    return {
      total: coupons.length,
      activeCount,
      globalCount,
      personalCount
    };
  }, [coupons]);

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isTenantAdminUser) {
      return;
    }

    setFormError(null);

    const normalizedCode = code.trim().toUpperCase().replace(/\s+/g, '');
    if (!normalizedCode) {
      setFormError('Ingresa un código de cupón válido (sin espacios).');
      return;
    }
    if (normalizedCode.length > 64) {
      setFormError('El código del cupón no puede superar los 64 caracteres.');
      return;
    }

    const parsedValue = Number(discountValue);
    if (!Number.isFinite(parsedValue) || !Number.isInteger(parsedValue) || parsedValue < 1) {
      setFormError('El valor de descuento debe ser un número entero mayor o igual a 1.');
      return;
    }
    if (discountType === 'PERCENT' && parsedValue > 100) {
      setFormError('Un descuento porcentual debe estar entre 1% y 100%.');
      return;
    }

    let parsedMinOrder: number | null = null;
    if (minOrderAmount.trim() !== '') {
      const candidate = Number(minOrderAmount);
      if (!Number.isFinite(candidate) || !Number.isInteger(candidate) || candidate < 0) {
        setFormError('El monto mínimo de pedido debe ser un entero mayor o igual a 0.');
        return;
      }
      parsedMinOrder = candidate;
    }

    let parsedMaxUses: number | null = null;
    if (maxUses.trim() !== '') {
      const candidate = Number(maxUses);
      if (!Number.isFinite(candidate) || !Number.isInteger(candidate) || candidate < 1) {
        setFormError('El máximo de usos debe ser un número entero mayor o igual a 1.');
        return;
      }
      parsedMaxUses = candidate;
    }

    let parsedExpiresAt: string | null = null;
    if (expiresAtInput.trim() !== '') {
      const parsedDate = new Date(expiresAtInput);
      if (Number.isNaN(parsedDate.getTime())) {
        setFormError('La fecha de expiración no es válida.');
        return;
      }
      parsedExpiresAt = parsedDate.toISOString();
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length > 250) {
      setFormError('La descripción no puede superar los 250 caracteres.');
      return;
    }

    setIsCreating(true);
    try {
      await storeApi.createCoupon({
        code: normalizedCode,
        description: trimmedDesc,
        discountType,
        discountValue: parsedValue,
        minOrderAmount: parsedMinOrder,
        maxUses: parsedMaxUses,
        expiresAt: parsedExpiresAt
      });

      setCode('');
      setDiscountType('PERCENT');
      setDiscountValue('15');
      setDescription('');
      setMinOrderAmount('');
      setMaxUses('');
      setExpiresAtInput('');
      showToast('Cupón de descuento creado.', 'success');
      await fetchCoupons();
    } catch (err) {
      let msg = t('common.errorGeneric');
      if (err instanceof ApiClientError) {
        if (err.status === 409 || err.code === 'UNIQUE_CONSTRAINT') {
          msg = 'Ya existe un cupón con ese código.';
        } else {
          msg = err.message;
        }
      }
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isTenantAdminUser) {
      return;
    }
    setIsDeleting(true);
    try {
      await storeApi.deleteCoupon(deleteTarget.id);
      showToast(`Cupón ${deleteTarget.code} eliminado.`, 'info');
      setDeleteTarget(null);
      await fetchCoupons();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Ticket className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Códigos de Descuento (Cupones)
              </h2>
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              Administra códigos promocionales globales y revisa los cupones emitidos por
              fidelización.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchCoupons()}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-main)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">Total Cupones</p>
            <p className="mt-1 text-xl font-bold text-[var(--text-main)]">{stats.total}</p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">Activos</p>
            <p className="mt-1 text-xl font-bold text-[var(--color-success)]">{stats.activeCount}</p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">Globales</p>
            <p className="mt-1 text-xl font-bold text-[var(--color-primary-text)]">
              {stats.globalCount}
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">Fidelización</p>
            <p className="mt-1 text-xl font-bold text-[var(--color-secondary-text)]">
              {stats.personalCount}
            </p>
          </div>
        </div>
      </section>

      {!isTenantAdminUser ? (
        <div
          role="note"
          className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] px-4 py-3 text-sm text-[var(--color-warning)]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Modo solo lectura: como Admin Local puedes consultar los cupones vigentes, pero solo el
            Admin General puede crear o eliminar códigos promocionales.
          </p>
        </div>
      ) : (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex items-center gap-2">
            <Plus className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[var(--text-main)]">
              Crear Nuevo Cupón Global
            </h3>
          </div>

          <form onSubmit={handleCreateSubmit} className="space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label htmlFor={codeId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Código del Cupón *
                </label>
                <input
                  id={codeId}
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  placeholder="Ej: BIENVENIDO15"
                  maxLength={64}
                  required
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm font-mono uppercase text-[var(--text-main)] placeholder:font-sans placeholder:normal-case placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Sin espacios. Se guarda en mayúsculas.
                </p>
              </div>

              <div>
                <label htmlFor={typeId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Tipo de Descuento
                </label>
                <select
                  id={typeId}
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                >
                  <option value="PERCENT">Porcentaje (%)</option>
                  <option value="FIXED">Monto Fijo ($ CLP)</option>
                </select>
              </div>

              <div>
                <label htmlFor={valueId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Valor ({discountType === 'PERCENT' ? '%' : '$ CLP'}) *
                </label>
                <input
                  id={valueId}
                  type="number"
                  min={1}
                  max={discountType === 'PERCENT' ? 100 : undefined}
                  step={1}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div className="md:col-span-2">
                <label htmlFor={descId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Descripción (opcional)
                </label>
                <input
                  id={descId}
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ej: 15% de descuento en tu pedido online"
                  maxLength={250}
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={minOrderId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Mínimo Compra ($ CLP)
                </label>
                <input
                  id={minOrderId}
                  type="number"
                  min={0}
                  step={500}
                  value={minOrderAmount}
                  onChange={(e) => setMinOrderAmount(e.target.value)}
                  placeholder="Sin mínimo"
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={maxUsesId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Límite de Usos
                </label>
                <input
                  id={maxUsesId}
                  type="number"
                  min={1}
                  step={1}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  placeholder="Ilimitado"
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="w-full max-w-xs">
                <label htmlFor={expiresId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Fecha de Expiración (opcional)
                </label>
                <input
                  id={expiresId}
                  type="datetime-local"
                  value={expiresAtInput}
                  onChange={(e) => setExpiresAtInput(e.target.value)}
                  disabled={isCreating}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <button
                type="submit"
                disabled={isCreating}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCreating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Crear Cupón</span>
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--text-main)]">Cupones Registrados</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Mostrando {filteredCoupons.length} de {coupons.length} cupones
            </p>
          </div>

          <div className="grid w-full grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <div className="relative min-w-[210px]">
              <label htmlFor={searchId} className="sr-only">
                Buscar cupón por código o descripción
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id={searchId}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar código o detalle..."
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] pl-9 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
              />
            </div>

            <div>
              <label htmlFor={scopeFilterId} className="sr-only">
                Filtrar por alcance
              </label>
              <select
                id={scopeFilterId}
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as CouponScopeFilter)}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="ALL">Todos los alcances</option>
                <option value="GLOBAL">Solo Globales</option>
                <option value="PERSONAL">Solo Fidelización</option>
              </select>
            </div>

            <div>
              <label htmlFor={statusFilterId} className="sr-only">
                Filtrar por estado
              </label>
              <select
                id={statusFilterId}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as CouponStatusFilter)}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
              >
                <option value="ALL">Todos los estados</option>
                <option value="ACTIVE">Activos</option>
                <option value="EXPIRED">Expirados</option>
                <option value="INACTIVE">Inactivos</option>
              </select>
            </div>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchCoupons()}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-danger)]"
            >
              Reintentar
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-3" role="status" aria-live="polite">
            <div className="h-20 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            <div className="h-20 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
          </div>
        ) : filteredCoupons.length === 0 ? (
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] px-6 py-10 text-center">
            <Tag className="mx-auto mb-2 h-7 w-7 text-[var(--text-muted)]" aria-hidden="true" />
            <p className="text-sm font-semibold text-[var(--text-main)]">
              {coupons.length === 0
                ? 'No hay cupones registrados aún.'
                : 'Ningún cupón coincide con los filtros aplicados.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCoupons.map((coupon) => {
              const status = resolveCouponStatus(coupon);
              const isPersonal = coupon.assignedUserId !== null;
              const discountText =
                coupon.discountType === 'PERCENT'
                  ? `${coupon.discountValue}% OFF`
                  : `${formatCLP(coupon.discountValue)} OFF`;

              return (
                <article
                  key={coupon.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-md)] border border-dashed border-[var(--color-primary)]/45 bg-[var(--bg-elevated)] px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-sm font-extrabold tracking-wide text-[var(--color-primary-text)] shadow-xs">
                        <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                        {coupon.code}
                      </span>

                      <span className="rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2.5 py-1 text-xs font-bold text-[var(--color-primary-foreground)]">
                        {discountText}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-0.5 text-xs font-semibold ${
                          isPersonal
                            ? 'bg-[var(--color-secondary)]/15 text-[var(--color-secondary-text)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-main)]'
                        }`}
                      >
                        {isPersonal && <UserCheck className="h-3 w-3" aria-hidden="true" />}
                        {isPersonal ? 'Personal / Fidelización' : 'Global'}
                      </span>

                      {status === 'ACTIVE' && (
                        <span className="rounded-[var(--radius-full)] bg-[var(--color-success-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-success)]">
                          Activo
                        </span>
                      )}
                      {status === 'EXPIRED' && (
                        <span className="rounded-[var(--radius-full)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-warning)]">
                          Expirado
                        </span>
                      )}
                      {status === 'INACTIVE' && (
                        <span className="rounded-[var(--radius-full)] bg-[var(--color-danger-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-danger)]">
                          Inactivo
                        </span>
                      )}
                    </div>

                    {coupon.description && (
                      <p className="text-sm text-[var(--text-main)]">{coupon.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                      <span>
                        Mínimo:{' '}
                        {coupon.minOrderAmount && coupon.minOrderAmount > 0
                          ? formatCLP(coupon.minOrderAmount)
                          : 'Sin mínimo'}
                      </span>
                      <span>
                        Usos:{' '}
                        {coupon.maxUses != null
                          ? `${coupon.usageCount ?? 0} / ${coupon.maxUses}`
                          : `${coupon.usageCount ?? 0} (ilimitado)`}
                      </span>
                      {coupon.expiresAt && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          Expira: {formatSantiagoDate(coupon.expiresAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {isTenantAdminUser && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(coupon)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-surface)] px-3.5 text-sm font-semibold text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger-bg)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>Eliminar</span>
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <DeleteCouponModal
        coupon={deleteTarget}
        isDeleting={isDeleting}
        onCancel={() => {
          if (!isDeleting) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
