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
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Clock,
  Edit3,
  Loader2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { BranchDto } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { DeliveryZoneMapEditor } from './DeliveryZoneMapEditor';
import { formatCLP } from './admin-labels';

const DEFAULT_SCHEDULE_TEXT = 'Lun a Sáb 11:30 - 23:00 | Dom 13:00 - 21:30';

interface DeleteBranchModalProps {
  branch: BranchDto | null;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

function DeleteBranchModal({
  branch,
  isDeleting,
  onCancel,
  onConfirm
}: DeleteBranchModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!branch) {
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
  }, [branch]);

  useEffect(() => {
    if (!branch) {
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
  }, [branch, isDeleting, onCancel]);

  if (!branch) {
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
              Eliminar sucursal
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
            ¿Confirmas eliminar la sucursal{' '}
            <span className="font-bold text-[var(--color-primary-text)]">
              {branch.name} ({branch.commune})
            </span>
            ?
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Si existen pedidos históricos vinculados, el servidor validará las restricciones de
            integridad antes de completar la operación.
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
            <span>Eliminar sucursal</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function BranchesView() {
  const {
    user,
    isTenantAdminUser,
    branches,
    branchesLoading,
    refreshBranches,
    selectedBranchId,
    storeStatus,
    refreshStoreStatus
  } = useAdminShell();
  const { refreshBootstrap } = useBootstrap();
  const { showToast } = useToast();
  const { t } = useI18n();
  const searchParams = useSearchParams();

  const queryBranchId = searchParams.get('branchId') || '';

  const [zoneBranchId, setZoneBranchId] = useState<string>('');
  const [editingBranchId, setEditingBranchId] = useState<string>('');
  const [name, setName] = useState('');
  const [commune, setCommune] = useState('');
  const [address, setAddress] = useState('');
  const [scheduleText, setScheduleText] = useState(DEFAULT_SCHEDULE_TEXT);
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [isOpen, setIsOpen] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BranchDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const deliveryZoneSectionRef = useRef<HTMLElement | null>(null);
  const editorSectionRef = useRef<HTMLElement | null>(null);
  const appliedQueryBranchIdRef = useRef<string | null>(null);
  const appliedSelectedBranchIdRef = useRef<string | null>(null);

  const quickSelectId = useId();
  const nameId = useId();
  const communeId = useId();
  const addressId = useId();
  const scheduleId = useId();
  const phoneId = useId();
  const whatsappId = useId();
  const latId = useId();
  const lngId = useId();
  const isOpenId = useId();

  useEffect(() => {
    if (!isTenantAdminUser) {
      appliedQueryBranchIdRef.current = null;
      appliedSelectedBranchIdRef.current = null;
      setZoneBranchId(user.branchId || '');
      return;
    }

    if (queryBranchId !== appliedQueryBranchIdRef.current) {
      if (!queryBranchId) {
        appliedQueryBranchIdRef.current = '';
      } else if (branches.some((b) => b.id === queryBranchId)) {
        appliedQueryBranchIdRef.current = queryBranchId;
        appliedSelectedBranchIdRef.current = selectedBranchId;
        setZoneBranchId(queryBranchId);
        return;
      }
    }

    if (selectedBranchId !== appliedSelectedBranchIdRef.current) {
      if (!selectedBranchId) {
        appliedSelectedBranchIdRef.current = '';
      } else if (branches.some((b) => b.id === selectedBranchId)) {
        appliedSelectedBranchIdRef.current = selectedBranchId;
        setZoneBranchId(selectedBranchId);
        return;
      }
    }

    setZoneBranchId((prev) => {
      if (prev && branches.some((b) => b.id === prev)) {
        return prev;
      }
      if (queryBranchId && branches.some((b) => b.id === queryBranchId)) {
        return queryBranchId;
      }
      if (selectedBranchId && branches.some((b) => b.id === selectedBranchId)) {
        return selectedBranchId;
      }
      return branches[0]?.id ?? '';
    });
  }, [isTenantAdminUser, user.branchId, queryBranchId, selectedBranchId, branches]);

  const syncAll = useCallback(async () => {
    await Promise.all([refreshBranches(), refreshStoreStatus(), refreshBootstrap()]);
  }, [refreshBranches, refreshStoreStatus, refreshBootstrap]);

  const resetEditor = useCallback(() => {
    setEditingBranchId('');
    setName('');
    setCommune('');
    setAddress('');
    setScheduleText(DEFAULT_SCHEDULE_TEXT);
    setPhone('');
    setWhatsapp('');
    setLatStr('');
    setLngStr('');
    setIsOpen(true);
    setFormError(null);
  }, []);

  const loadBranchIntoEditor = useCallback((branch: BranchDto, scroll = true) => {
    setEditingBranchId(branch.id);
    setName(branch.name);
    setCommune(branch.commune);
    setAddress(branch.address);
    setScheduleText(branch.scheduleText || DEFAULT_SCHEDULE_TEXT);
    setPhone(branch.phone || '');
    setWhatsapp(branch.whatsapp || '');
    setLatStr(branch.lat !== null && branch.lat !== undefined ? String(branch.lat) : '');
    setLngStr(branch.lng !== null && branch.lng !== undefined ? String(branch.lng) : '');
    setIsOpen(branch.isOpen);
    setFormError(null);

    if (scroll) {
      editorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleQuickSelectChange = (branchId: string) => {
    if (!branchId) {
      resetEditor();
      return;
    }
    const found = branches.find((b) => b.id === branchId);
    if (found) {
      loadBranchIntoEditor(found, false);
    }
  };

  const handleJumpToDeliveryZone = (branchId: string) => {
    setZoneBranchId(branchId);
    deliveryZoneSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isTenantAdminUser) {
      return;
    }

    setFormError(null);

    const trimmedName = name.trim();
    const trimmedCommune = commune.trim();
    const trimmedAddress = address.trim();
    const trimmedSchedule = scheduleText.trim();

    if (!trimmedName || !trimmedCommune || !trimmedAddress || !trimmedSchedule) {
      setFormError('Nombre, Comuna, Dirección y Horario son campos obligatorios.');
      return;
    }

    let parsedLat: number | null | undefined;
    if (latStr.trim() !== '') {
      const candidate = Number(latStr.trim());
      if (!Number.isFinite(candidate) || candidate < -90 || candidate > 90) {
        setFormError('La latitud debe ser un número válido entre -90 y 90.');
        return;
      }
      parsedLat = candidate;
    } else if (editingBranchId) {
      parsedLat = null;
    }

    let parsedLng: number | null | undefined;
    if (lngStr.trim() !== '') {
      const candidate = Number(lngStr.trim());
      if (!Number.isFinite(candidate) || candidate < -180 || candidate > 180) {
        setFormError('La longitud debe ser un número válido entre -180 y 180.');
        return;
      }
      parsedLng = candidate;
    } else if (editingBranchId) {
      parsedLng = null;
    }

    const payload: Partial<BranchDto> = {
      name: trimmedName,
      commune: trimmedCommune,
      address: trimmedAddress,
      scheduleText: trimmedSchedule,
      phone: phone.trim(),
      whatsapp: whatsapp.trim(),
      isOpen,
      ...(parsedLat !== undefined ? { lat: parsedLat } : {}),
      ...(parsedLng !== undefined ? { lng: parsedLng } : {})
    };

    setIsSubmitting(true);
    try {
      let createdBranchId: string | null = null;
      if (editingBranchId) {
        await storeApi.updateBranch(editingBranchId, payload);
        showToast('Sucursal actualizada.', 'success');
      } else {
        const res = await storeApi.createBranch(payload);
        createdBranchId = res.branch?.id ?? null;
        showToast('Sucursal creada correctamente.', 'success');
      }
      await syncAll();
      if (createdBranchId) {
        setZoneBranchId(createdBranchId);
      }
      resetEditor();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isTenantAdminUser) {
      return;
    }
    setIsDeleting(true);
    try {
      await storeApi.deleteBranch(deleteTarget.id);
      if (editingBranchId === deleteTarget.id) {
        resetEditor();
      }
      showToast(`Sucursal ${deleteTarget.name} eliminada.`, 'info');
      setDeleteTarget(null);
      await syncAll();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      showToast(msg, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const branchSummary = useMemo(() => {
    const openCount = branches.filter((b) => b.isOpen).length;
    return {
      total: branches.length,
      openCount,
      pausedCount: branches.length - openCount
    };
  }, [branches]);

  return (
    <div className="space-y-6">
      <DeliveryZoneMapEditor
        branches={branches}
        branchesLoading={branchesLoading}
        activeBranchId={zoneBranchId}
        onSelectBranchId={setZoneBranchId}
        isTenantAdminUser={isTenantAdminUser}
        lockedBranchId={user.branchId}
        storeStatus={storeStatus}
        onSaved={syncAll}
        sectionRef={deliveryZoneSectionRef}
      />

      {isTenantAdminUser && (
        <section
          ref={editorSectionRef}
          className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)]"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-color)] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden="true" />
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  Administrar Sucursales ({branchSummary.openCount} abiertas / {branchSummary.pausedCount}{' '}
                  pausadas)
                </h2>
              </div>
              <p className="text-sm text-[var(--text-muted)]">
                Crea o actualiza locales, horarios, datos de contacto y coordenadas geográficas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div>
                <label htmlFor={quickSelectId} className="sr-only">
                  Seleccionar sucursal para editar
                </label>
                <select
                  id={quickSelectId}
                  value={editingBranchId}
                  onChange={(e) => handleQuickSelectChange(e.target.value)}
                  className="min-h-[44px] rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                >
                  <option value="">+ Crear nueva sucursal</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} — {branch.commune}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={resetEditor}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-main)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva</span>
              </button>

              <button
                type="button"
                onClick={() => void refreshBranches()}
                disabled={branchesLoading}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-main)] disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${branchesLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Recargar</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mb-6 space-y-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4" noValidate>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[var(--text-main)]">
                {editingBranchId ? `Editando: ${name || 'Sucursal'}` : 'Nueva Sucursal'}
              </h3>
              {editingBranchId && (
                <button
                  type="button"
                  onClick={resetEditor}
                  className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                >
                  Cancelar edición
                </button>
              )}
            </div>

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
                <label htmlFor={nameId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Nombre de Sucursal *
                </label>
                <input
                  id={nameId}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  required
                  disabled={isSubmitting}
                  placeholder="Ej: Local Centro"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={communeId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Ciudad / Comuna *
                </label>
                <input
                  id={communeId}
                  type="text"
                  value={commune}
                  onChange={(e) => setCommune(e.target.value)}
                  maxLength={100}
                  required
                  disabled={isSubmitting}
                  placeholder="Ej: Pudahuel"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={addressId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Dirección Exacta *
                </label>
                <input
                  id={addressId}
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={200}
                  required
                  disabled={isSubmitting}
                  placeholder="Ej: Av. Principal 450"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-1">
                <label htmlFor={scheduleId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Horario Texto *
                </label>
                <input
                  id={scheduleId}
                  type="text"
                  value={scheduleText}
                  onChange={(e) => setScheduleText(e.target.value)}
                  maxLength={200}
                  required
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={phoneId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Teléfono
                </label>
                <input
                  id={phoneId}
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={30}
                  disabled={isSubmitting}
                  placeholder="+56 9 1234 5678"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={whatsappId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  WhatsApp (569XXXXXXXX)
                </label>
                <input
                  id={whatsappId}
                  type="text"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  maxLength={30}
                  disabled={isSubmitting}
                  placeholder="56912345678"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor={latId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Latitud (Mapa, opcional)
                </label>
                <input
                  id={latId}
                  type="number"
                  step="0.0001"
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="-34.1704"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div>
                <label htmlFor={lngId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Longitud (Mapa, opcional)
                </label>
                <input
                  id={lngId}
                  type="number"
                  step="0.0001"
                  value={lngStr}
                  onChange={(e) => setLngStr(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="-70.7407"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label
                  htmlFor={isOpenId}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--text-main)]"
                >
                  <input
                    id={isOpenId}
                    type="checkbox"
                    checked={isOpen}
                    onChange={(e) => setIsOpen(e.target.checked)}
                    disabled={isSubmitting}
                    className="h-5 w-5 rounded accent-[var(--color-primary)]"
                  />
                  <span>Sucursal Abierta</span>
                </label>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {editingBranchId ? 'Actualizar Sucursal' : 'Guardar Nueva Sucursal'}
                  </span>
                </button>
              </div>
            </div>
          </form>

          {branchesLoading && branches.length === 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" role="status">
              <div className="h-32 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
              <div className="h-32 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-elevated)]" />
            </div>
          ) : branches.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-8 text-center">
              <p className="text-sm font-semibold text-[var(--text-main)]">
                No hay sucursales registradas todavía.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {branches.map((branch) => {
                const isSelectedZone = branch.id === zoneBranchId;
                return (
                  <article
                    key={branch.id}
                    className={`flex flex-col justify-between gap-4 rounded-[var(--radius-md)] border bg-[var(--bg-main)] p-4 transition-colors ${
                      isSelectedZone
                        ? 'border-[var(--color-primary)]'
                        : 'border-[var(--border-color)]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[var(--text-main)]">
                            {branch.name}
                          </h3>
                          <span className="rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                            {branch.commune}
                          </span>
                        </div>
                        <span
                          className={`rounded-[var(--radius-full)] px-2.5 py-0.5 text-xs font-bold ${
                            branch.isOpen
                              ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                              : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                          }`}
                        >
                          {branch.isOpen ? 'Abierta' : 'Pausada'}
                        </span>
                      </div>

                      <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{branch.address}</span>
                      </p>

                      <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{branch.scheduleText || 'Sin horario definido'}</span>
                      </p>

                      {(branch.phone || branch.whatsapp) && (
                        <p className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {branch.phone || 'Sin teléfono'}
                          </span>
                          {branch.whatsapp && <span>WhatsApp: {branch.whatsapp}</span>}
                        </p>
                      )}

                      <p className="text-xs font-medium text-[var(--text-main)]">
                        Delivery base: {formatCLP(branch.deliveryBaseFee)} hasta{' '}
                        {branch.deliveryBaseRadiusKm.toFixed(1)} km (+
                        {formatCLP(branch.deliveryExtraPerKm)}/km, máx{' '}
                        {branch.deliveryMaxRadiusKm.toFixed(1)} km)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] pt-3">
                      <button
                        type="button"
                        onClick={() => loadBranchIntoEditor(branch, true)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleJumpToDeliveryZone(branch.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-primary)]/40 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-primary-text)] transition-colors hover:bg-[var(--color-primary)]/10"
                      >
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Zona Delivery</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(branch)}
                        className="ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger-bg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      <DeleteBranchModal
        branch={deleteTarget}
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
