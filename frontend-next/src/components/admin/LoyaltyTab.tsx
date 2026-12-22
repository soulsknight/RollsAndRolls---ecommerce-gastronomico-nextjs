'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  Loader2,
  MessageCircle,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import type {
  DiscountType,
  LoyaltyGrantType,
  LoyaltyOverviewDto
} from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatCLP, formatSantiagoDateTime } from './admin-labels';

type LoyaltyPeriod = '30d' | '90d' | 'all';
type LoyaltySubTab = 'birthdays' | 'frequent' | 'history';

interface GrantModalTarget {
  userId: string;
  fullName: string;
  email: string;
  marketingOptIn: boolean;
  grantType: LoyaltyGrantType;
  preferredBranchId: string | null;
  preferredBranchCommune: string;
}

interface LastGrantResult {
  couponCode: string;
  recipientName: string;
  grantType: LoyaltyGrantType;
  emailSent: boolean;
  emailSimulated: boolean;
  emailError: string | null;
  whatsappUrl: string | null;
}

export function LoyaltyTab() {
  const { enabledModules } = useBootstrap();
  const { effectiveBranchId, updateSidebarCounts } = useAdminShell();
  const { showToast } = useToast();

  const isLoyaltyEnabled = enabledModules.loyalty !== false;

  const [period, setPeriod] = useState<LoyaltyPeriod>('90d');
  const [subTab, setSubTab] = useState<LoyaltySubTab>('birthdays');
  const [overview, setOverview] = useState<LoyaltyOverviewDto | null>(null);
  const [loading, setLoading] = useState<boolean>(isLoyaltyEnabled);
  const [error, setError] = useState<string | null>(null);

  const [lastGrantResult, setLastGrantResult] = useState<LastGrantResult | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [grantTarget, setGrantTarget] = useState<GrantModalTarget | null>(null);
  const [discountType, setDiscountType] = useState<DiscountType>('PERCENT');
  const [discountValue, setDiscountValue] = useState('20');
  const [expiresInDays, setExpiresInDays] = useState('14');
  const [adminNote, setAdminNote] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const requestIdRef = useRef(0);
  const modalDialogRef = useRef<HTMLDivElement | null>(null);
  const modalSelectRef = useRef<HTMLSelectElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const modalTitleId = useId();
  const discountTypeId = useId();
  const discountValueId = useId();
  const expiresId = useId();
  const noteId = useId();
  const sendEmailId = useId();

  const loadOverview = useCallback(async () => {
    if (!isLoyaltyEnabled) {
      setLoading(false);
      return;
    }

    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const data = await adminApi.getLoyaltyOverview({
        branchId: effectiveBranchId || undefined,
        period
      });
      if (reqId !== requestIdRef.current) {
        return;
      }
      setOverview(data);
      updateSidebarCounts({
        loyaltyCandidates: data.summary?.birthdaysEligibleWithOptIn ?? 0
      });
    } catch (err) {
      if (reqId !== requestIdRef.current) {
        return;
      }
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'No pudimos cargar el resumen de fidelización.';
      setError(message);
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [effectiveBranchId, isLoyaltyEnabled, period, updateSidebarCounts]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const openGrantModal = (target: GrantModalTarget) => {
    if (!target.marketingOptIn) {
      showToast(
        'Bloqueado por Ley N° 21.719: el cliente no ha otorgado consentimiento para beneficios.',
        'warning'
      );
      return;
    }
    setGrantTarget(target);
    setDiscountType('PERCENT');
    setDiscountValue(target.grantType === 'BIRTHDAY' ? '20' : '15');
    setExpiresInDays('14');
    setAdminNote('');
    setSendEmail(true);
    setModalError(null);
  };

  const closeGrantModal = useCallback(() => {
    if (isSubmitting) {
      return;
    }
    setGrantTarget(null);
    setModalError(null);
  }, [isSubmitting]);

  const isGrantModalOpen = Boolean(grantTarget);

  useEffect(() => {
    if (!isGrantModalOpen) {
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      modalSelectRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      lastFocusedRef.current?.focus?.();
    };
  }, [isGrantModalOpen]);

  useEffect(() => {
    if (!isGrantModalOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault();
        closeGrantModal();
        return;
      }

      if (event.key === 'Tab' && modalDialogRef.current) {
        const focusable = modalDialogRef.current.querySelectorAll<HTMLElement>(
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
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isGrantModalOpen, isSubmitting, closeGrantModal]);

  const handleDiscountTypeChange = (nextType: DiscountType) => {
    setDiscountType(nextType);
    if (nextType === 'FIXED') {
      setDiscountValue('4000');
    } else {
      setDiscountValue(grantTarget?.grantType === 'BIRTHDAY' ? '20' : '15');
    }
  };

  const handleCopyLastCode = async () => {
    if (!lastGrantResult?.couponCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(lastGrantResult.couponCode);
      setCopiedCode(true);
      showToast(`Código ${lastGrantResult.couponCode} copiado al portapapeles.`, 'success');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('No pudimos copiar automáticamente. Copia el código manualmente.', 'warning');
    }
  };

  const handleSubmitGrant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!grantTarget) {
      return;
    }

    setModalError(null);
    const parsedValue = Number(discountValue);
    const parsedDays = Number(expiresInDays);

    if (discountType === 'PERCENT') {
      if (!Number.isFinite(parsedValue) || parsedValue < 5 || parsedValue > 50) {
        setModalError('El porcentaje de descuento debe estar entre 5% y 50%.');
        return;
      }
    } else if (!Number.isFinite(parsedValue) || parsedValue < 1000 || parsedValue > 25000) {
      setModalError('El descuento fijo debe estar entre $1.000 y $25.000 CLP.');
      return;
    }

    if (!Number.isFinite(parsedDays) || parsedDays < 3 || parsedDays > 60) {
      setModalError('La vigencia del cupón debe estar entre 3 y 60 días.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await adminApi.approveLoyaltyGrant({
        userId: grantTarget.userId,
        grantType: grantTarget.grantType,
        discountType,
        discountValue: Math.round(parsedValue),
        expiresInDays: Math.round(parsedDays),
        adminNote: adminNote.trim() || undefined,
        sendEmail,
        branchId: effectiveBranchId || grantTarget.preferredBranchId || null
      });

      const resolvedCode = res.coupon?.code || res.grant?.couponCode || '';
      setLastGrantResult({
        couponCode: resolvedCode,
        recipientName: grantTarget.fullName,
        grantType: grantTarget.grantType,
        emailSent: Boolean(res.emailSent),
        emailSimulated: Boolean(res.emailSimulated),
        emailError: res.emailError ?? null,
        whatsappUrl: res.whatsappUrl ?? null
      });
      setCopiedCode(false);
      setGrantTarget(null);
      showToast(res.message || `Cupón ${resolvedCode} aprobado y asignado.`, 'success');
      await loadOverview();
    } catch (err) {
      let msg = 'No pudimos otorgar el beneficio.';
      if (err instanceof ApiClientError) {
        if (err.code === 'MARKETING_OPT_IN_REQUIRED' || err.status === 403) {
          msg =
            err.message ||
            'Bloqueado por Ley N° 21.719: el cliente no mantiene autorización de marketing vigente.';
        } else if (err.status === 409) {
          msg =
            err.message ||
            'Este cliente ya recibió su beneficio de cumpleaños en el año en curso.';
        } else {
          msg = err.message;
        }
      }
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isLoyaltyEnabled) {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-3 text-base font-bold text-[var(--text-main)]">
          Módulo de Fidelización deshabilitado
        </h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">
          El módulo de Fidelización Ley N° 21.719 no está activo en la configuración actual del
          comercio. Puedes continuar operando Soporte y Reclamos desde la pestaña correspondiente.
        </p>
      </div>
    );
  }

  const summary = overview?.summary;
  const birthdays = overview?.birthdays ?? [];
  const frequentCustomers = overview?.frequentCustomers ?? [];
  const recentGrants = overview?.recentGrants ?? [];
  const currentYear = overview?.todaySantiago
    ? overview.todaySantiago.slice(0, 4)
    : String(new Date().getFullYear());

  return (
    <div className="space-y-5">
      {/* Ley 21.719 Compliance Banner */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--color-secondary)]/30 bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:flex-row sm:items-start">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] text-[var(--color-success)]">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-[var(--text-main)]">
            Programa de Fidelización con Aprobación Administrativa (Ley N° 21.719)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            Cada cupón de cumpleaños o cliente frecuente requiere aprobación explícita del equipo.
            Los usuarios sin consentimiento voluntario de beneficios permanecen bloqueados
            automáticamente, y cada correo incluye revocación en 1 clic.
          </p>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Consentimiento Activo
            </span>
            <UserCheck className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {summary ? `${summary.optInRatePercent}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {summary
              ? `${summary.totalClientsWithOptIn} de ${summary.totalActiveClients} clientes autorizados`
              : 'Calculando tasa de consentimiento...'}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Cumpleaños Elegibles
            </span>
            <Gift className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {summary ? summary.birthdaysEligibleWithOptIn : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Ventana próxima + mes actual con consentimiento
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Clientes Frecuentes
            </span>
            <Award className="h-4 w-4 text-[var(--color-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {summary ? summary.frequentCandidatesCount : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Con compras pagadas en el período seleccionado
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Beneficios del Mes
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--color-secondary-text)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-[var(--text-main)]">
            {summary ? summary.grantsThisMonth : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Cupones personales aprobados y auditados
          </p>
        </div>
      </div>

      {/* Post-grant confirmation banner */}
      {lastGrantResult && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-success)]/35 bg-[var(--color-success-bg)] p-4 text-[var(--text-main)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-[var(--color-success)]"
                aria-hidden="true"
              />
              <span className="text-sm font-bold">
                Beneficio aprobado para {lastGrantResult.recipientName}:
              </span>
              <code className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-sm font-extrabold text-[var(--color-primary-text)]">
                {lastGrantResult.couponCode}
              </code>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {lastGrantResult.emailSent
                ? lastGrantResult.emailSimulated
                  ? 'Correo simulado en entorno local con el código personal del cliente.'
                  : 'Correo enviado automáticamente al cliente con su código personal.'
                : lastGrantResult.emailError
                  ? `Cupón asignado al perfil, pero el correo falló: ${lastGrantResult.emailError}`
                  : 'Cupón personal asignado al perfil del cliente (sin envío de correo).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLastCode}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
            >
              {copiedCode ? (
                <Check className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copiedCode ? 'Copiado' : 'Copiar código'}</span>
            </button>

            {lastGrantResult.whatsappUrl && (
              <a
                href={lastGrantResult.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-3 text-xs font-semibold text-[var(--color-secondary-foreground)] transition-colors hover:bg-[var(--color-secondary-hover)]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>Enviar por WhatsApp</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}

            <button
              type="button"
              onClick={() => setLastGrantResult(null)}
              aria-label="Cerrar aviso de beneficio"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-main)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Sub-tabs + Period Toolbar */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 border-b border-[var(--border-color)] p-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Categorías de fidelización"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { key: 'birthdays', label: 'Cumpleaños', count: birthdays.length },
                { key: 'frequent', label: 'Clientes Frecuentes', count: frequentCustomers.length },
                { key: 'history', label: 'Historial Aprobado', count: recentGrants.length }
              ] as const
            ).map((tab) => {
              const isSelected = subTab === tab.key;
              return (
                <button
                  key={tab.key}
                  id={`loyalty-subtab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`loyalty-subpanel-${tab.key}`}
                  onClick={() => setSubTab(tab.key)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border px-3.5 text-sm font-semibold transition-colors ${
                    isSelected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                      : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-bold text-[var(--text-muted)]">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="sr-only" htmlFor="loyalty-period-select">
              Período de análisis
            </label>
            <select
              id="loyalty-period-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value as LoyaltyPeriod)}
              className="min-h-[44px] rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm font-medium text-[var(--text-main)]"
            >
              <option value="30d">Últimos 30 días</option>
              <option value="90d">Últimos 90 días</option>
              <option value="all">Todo el histórico</option>
            </select>

            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60"
            >
              <RotateCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="m-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading && !overview ? (
          <div className="flex min-h-[220px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--color-primary-text)]"
                aria-hidden="true"
              />
              <span>Cargando candidatos de fidelización...</span>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {subTab === 'birthdays' && (
              <div
                id="loyalty-subpanel-birthdays"
                role="tabpanel"
                aria-labelledby="loyalty-subtab-birthdays"
              >
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Cumpleaños</th>
                    <th className="px-4 py-3">Actividad / Sucursal</th>
                    <th className="px-4 py-3">Consentimiento Ley 21.719</th>
                    <th className="px-4 py-3">Beneficio Anual</th>
                    <th className="px-4 py-3 text-right">Acción Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {birthdays.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                        No hay cumpleaños registrados en la ventana actual para esta sucursal.
                      </td>
                    </tr>
                  ) : (
                    birthdays.map((row) => {
                      const proximityText = row.isBirthdayToday
                        ? 'Cumpleaños Hoy'
                        : row.daysUntilBirthday < 0
                          ? `Hace ${Math.abs(row.daysUntilBirthday)} día(s)`
                          : row.daysUntilBirthday <= 14
                            ? `En ${row.daysUntilBirthday} día(s)`
                            : 'Este mes';

                      const disabledReason = !row.marketingOptIn
                        ? 'Bloqueado por Ley N° 21.719: sin autorización voluntaria.'
                        : row.alreadyGrantedThisYear
                          ? `Ya recibió su cupón anual (${row.thisYearGrant?.couponCode ?? ''}).`
                          : 'Aprobar y enviar cupón personal de cumpleaños';

                      return (
                        <tr
                          key={row.userId}
                          className="transition-colors hover:bg-[var(--bg-elevated)]/35"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[var(--text-main)]">{row.fullName}</p>
                            <p className="text-xs text-[var(--text-muted)]">{row.email}</p>
                            {row.phone && (
                              <p className="text-xs text-[var(--text-muted)]">{row.phone}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[var(--text-main)]">
                              {row.birthdayLabel}
                            </p>
                            <span
                              className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                                row.isBirthdayToday
                                  ? 'bg-[var(--color-primary)]/15 text-[var(--color-primary-text)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                              }`}
                            >
                              {proximityText}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[var(--text-main)]">
                              {row.paidOrdersCount} pedido(s) · {formatCLP(row.totalSpentCLP)}
                            </p>
                            <p className="text-xs text-[var(--text-muted)]">
                              Local habitual: {row.preferredBranchCommune || 'Sin definir'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {row.marketingOptIn ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-success)]">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Autorizó beneficios
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-danger)]">
                                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                Sin autorización (Ley 21.719)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {row.alreadyGrantedThisYear && row.thisYearGrant ? (
                              <span className="inline-flex rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--color-success)]">
                                Otorgado ({row.thisYearGrant.couponCode})
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-muted)]">
                                Pendiente {currentYear}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={!row.marketingOptIn || row.alreadyGrantedThisYear}
                              title={disabledReason}
                              onClick={() =>
                                openGrantModal({
                                  userId: row.userId,
                                  fullName: row.fullName,
                                  email: row.email,
                                  marketingOptIn: row.marketingOptIn,
                                  grantType: 'BIRTHDAY',
                                  preferredBranchId: row.preferredBranchId,
                                  preferredBranchCommune: row.preferredBranchCommune
                                })
                              }
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-xs font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                            >
                              <Gift className="h-4 w-4" aria-hidden="true" />
                              <span>Aprobar y Enviar Cupón</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              </div>
            )}

            {subTab === 'frequent' && (
              <div
                id="loyalty-subpanel-frequent"
                role="tabpanel"
                aria-labelledby="loyalty-subtab-frequent"
              >
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-4 py-3">Pos.</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Compras Pagadas</th>
                    <th className="px-4 py-3">Gasto Total / Ticket Prom.</th>
                    <th className="px-4 py-3">Consentimiento Ley 21.719</th>
                    <th className="px-4 py-3 text-right">Acción Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {frequentCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                        No hay clientes frecuentes registrados en el período seleccionado.
                      </td>
                    </tr>
                  ) : (
                    frequentCustomers.map((row, idx) => {
                      const isTop3 = idx < 3;
                      return (
                        <tr
                          key={row.userId}
                          className="transition-colors hover:bg-[var(--bg-elevated)]/35"
                        >
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex h-8 min-w-[36px] items-center justify-center rounded-full px-2 text-xs font-extrabold ${
                                isTop3
                                  ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-main)]'
                              }`}
                            >
                              #{idx + 1}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[var(--text-main)]">{row.fullName}</p>
                            <p className="text-xs text-[var(--text-muted)]">{row.email}</p>
                            {row.phone && (
                              <p className="text-xs text-[var(--text-muted)]">{row.phone}</p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[var(--text-main)]">
                              {row.ordersCount} compra(s)
                            </p>
                            <p className="text-xs text-[var(--text-muted)]">
                              Local: {row.preferredBranchCommune || 'Sin definir'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-bold text-[var(--text-main)]">
                              {formatCLP(row.totalSpentCLP)}
                            </p>
                            <p className="text-xs text-[var(--text-muted)]">
                              Ticket prom.: {formatCLP(row.avgTicketCLP)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <div className="space-y-1">
                              {row.marketingOptIn ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-success)]">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Autorizó beneficios
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-danger)]">
                                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                  Sin autorización (Ley 21.719)
                                </span>
                              )}
                              {row.recentGrantsCount > 0 && (
                                <p className="text-xs text-[var(--text-muted)]">
                                  {row.recentGrantsCount} beneficio(s) previos
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={!row.marketingOptIn}
                              title={
                                row.marketingOptIn
                                  ? 'Otorgar cupón de cliente frecuente'
                                  : 'Bloqueado por Ley N° 21.719: sin autorización voluntaria.'
                              }
                              onClick={() =>
                                openGrantModal({
                                  userId: row.userId,
                                  fullName: row.fullName,
                                  email: row.email,
                                  marketingOptIn: row.marketingOptIn,
                                  grantType: 'FREQUENT_CUSTOMER',
                                  preferredBranchId: row.preferredBranchId,
                                  preferredBranchCommune: row.preferredBranchCommune
                                })
                              }
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-secondary)] px-3.5 text-xs font-semibold text-[var(--color-secondary-foreground)] transition-colors hover:bg-[var(--color-secondary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-elevated)] disabled:text-[var(--text-muted)]"
                            >
                              <Award className="h-4 w-4" aria-hidden="true" />
                              <span>Otorgar Beneficio</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              </div>
            )}

            {subTab === 'history' && (
              <div
                id="loyalty-subpanel-history"
                role="tabpanel"
                aria-labelledby="loyalty-subtab-history"
              >
                <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Motivo</th>
                    <th className="px-4 py-3">Cupón Personal</th>
                    <th className="px-4 py-3">Sucursal / Aprobado por</th>
                    <th className="px-4 py-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {recentGrants.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                        Aún no existen beneficios aprobados en el historial.
                      </td>
                    </tr>
                  ) : (
                    recentGrants.map((g) => (
                      <tr
                        key={g.id}
                        className="transition-colors hover:bg-[var(--bg-elevated)]/35"
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-muted)]">
                          {formatSantiagoDateTime(g.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[var(--text-main)]">{g.recipientName}</p>
                          <p className="text-xs text-[var(--text-muted)]">{g.recipientEmail}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-main)]">
                            {g.grantType === 'BIRTHDAY' ? 'Cumpleaños' : 'Cliente Frecuente'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-bold text-[var(--color-primary-text)]">
                            {g.couponCode}
                          </p>
                          <p className="text-xs font-medium text-[var(--text-muted)]">
                            {g.discountType === 'FIXED'
                              ? `${formatCLP(g.discountValue)} OFF`
                              : `${g.discountValue}% OFF`}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[var(--text-main)]">
                            {g.branchCommune || 'Global'}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">Por: {g.approvedByName}</p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                g.couponUsed
                                  ? 'bg-[var(--color-secondary)]/15 text-[var(--color-secondary-text)]'
                                  : g.couponActive
                                    ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                              }`}
                            >
                              {g.couponUsed
                                ? 'Canjeado en compra'
                                : g.couponActive
                                  ? 'Activo en perfil'
                                  : 'Inactivo'}
                            </span>
                            <p className="text-xs text-[var(--text-muted)]">
                              {g.emailSent ? 'Correo enviado' : 'Solo cupón en perfil'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loyalty Grant Modal */}
      {grantTarget && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeGrantModal();
            }
          }}
        >
          <div
            ref={modalDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="w-full max-w-lg overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                  <Gift className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 id={modalTitleId} className="text-base font-bold text-[var(--text-main)]">
                    {grantTarget.grantType === 'BIRTHDAY'
                      ? 'Aprobar Cupón de Cumpleaños'
                      : 'Otorgar Beneficio Cliente Frecuente'}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Emisión individual auditada bajo Ley N° 21.719
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeGrantModal}
                disabled={isSubmitting}
                aria-label="Cerrar modal de fidelización"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitGrant} className="space-y-4 p-5" noValidate>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3.5 text-xs">
                <p className="font-semibold text-[var(--text-main)]">
                  Titular: {grantTarget.fullName} ({grantTarget.email})
                </p>
                <p className="mt-1 text-[var(--color-success)]">
                  Consentimiento Ley N° 21.719: Autorizado voluntariamente
                </p>
                <p className="mt-1 text-[var(--text-muted)]">
                  Motivo:{' '}
                  {grantTarget.grantType === 'BIRTHDAY'
                    ? 'Cumpleaños anual'
                    : 'Reconocimiento cliente frecuente'}{' '}
                  · Local habitual: {grantTarget.preferredBranchCommune || 'Global'}
                </p>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={discountTypeId}
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    Tipo de descuento
                  </label>
                  <select
                    ref={modalSelectRef}
                    id={discountTypeId}
                    value={discountType}
                    onChange={(e) => handleDiscountTypeChange(e.target.value as DiscountType)}
                    disabled={isSubmitting}
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  >
                    <option value="PERCENT">Porcentaje (%)</option>
                    <option value="FIXED">Monto Fijo ($ CLP)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={discountValueId}
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    {discountType === 'FIXED' ? 'Monto Fijo ($ CLP) *' : 'Porcentaje (%) *'}
                  </label>
                  <input
                    id={discountValueId}
                    type="number"
                    min={discountType === 'FIXED' ? 1000 : 5}
                    max={discountType === 'FIXED' ? 25000 : 50}
                    step={discountType === 'FIXED' ? 500 : 1}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    disabled={isSubmitting}
                    required
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  />
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {discountType === 'FIXED' ? 'Rango permitido: $1.000 - $25.000' : 'Rango permitido: 5% - 50%'}
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor={expiresId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Vigencia del cupón (días) *
                </label>
                <input
                  id={expiresId}
                  type="number"
                  min={3}
                  max={60}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                  disabled={isSubmitting}
                  required
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                />
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Rango permitido: 3 a 60 días desde la aprobación.
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor={noteId}
                    className="text-xs font-semibold text-[var(--text-main)]"
                  >
                    Mensaje o nota interna (opcional)
                  </label>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {adminNote.length}/200
                  </span>
                </div>
                <textarea
                  id={noteId}
                  rows={2}
                  maxLength={200}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Ej: Feliz cumpleaños de parte de todo el equipo."
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <label
                htmlFor={sendEmailId}
                className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-xs text-[var(--text-main)]"
              >
                <input
                  id={sendEmailId}
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  disabled={isSubmitting}
                  className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>
                  Enviar notificación por correo con enlace de revocación en 1 clic (Ley N° 21.719).
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-4">
                <button
                  type="button"
                  onClick={closeGrantModal}
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>Aprobar y Emitir Cupón</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
