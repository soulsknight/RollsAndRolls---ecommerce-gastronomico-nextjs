'use client';

import { useEffect, useId, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  KeyRound,
  Layers,
  Loader2,
  MailCheck,
  MapPin,
  Package,
  Palette,
  Phone,
  Plug,
  Save,
  Scale,
  Settings,
  ShoppingBag,
  Store,
  Truck
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import type { EnabledModules, SupportedLocale } from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatCLP, PASSWORD_POLICY_HINT, ROLE_LABELS, STRONG_PASSWORD_REGEX } from './admin-labels';
import { BrandingSettingsPanel } from './BrandingSettingsPanel';
import { EmailDiagnosticsPanel } from './EmailDiagnosticsPanel';
import { FaqCmsPanel } from './FaqCmsPanel';
import { IntegrationsPanel } from './IntegrationsPanel';
import { LegalPoliciesCmsPanel } from './LegalPoliciesCmsPanel';

type SettingsTabKey = 'general' | 'branding' | 'integrations' | 'email' | 'faqs' | 'policies';

const SETTINGS_TABS: Array<{
  key: SettingsTabKey;
  label: string;
  icon: typeof Settings;
}> = [
  { key: 'general', label: 'Horarios y Módulos', icon: Settings },
  { key: 'branding', label: 'Marca y Apariencia', icon: Palette },
  { key: 'integrations', label: 'Integraciones y Webhooks', icon: Plug },
  { key: 'email', label: 'Correo y DNS', icon: MailCheck },
  { key: 'faqs', label: 'Preguntas Frecuentes', icon: HelpCircle },
  { key: 'policies', label: 'Políticas Legales', icon: Scale }
];

const MODULE_GROUPS: Array<{
  title: string;
  items: Array<{ key: keyof EnabledModules; label: string; description: string }>;
}> = [
  {
    title: 'Canales de Venta',
    items: [
      {
        key: 'delivery',
        label: 'Despacho a Domicilio (Delivery)',
        description: 'Habilita cotización por distancia y envío a dirección.'
      },
      {
        key: 'pickup',
        label: 'Retiro en Local (Pickup)',
        description: 'Permite pedidos para retirar presencialmente en sucursal.'
      }
    ]
  },
  {
    title: 'Medios de Pago',
    items: [
      {
        key: 'mercadopago',
        label: 'Mercado Pago',
        description: 'Pagos online con Checkout Pro y webhooks automáticos.'
      },
      {
        key: 'transbank',
        label: 'Transbank Webpay Plus',
        description: 'Tarjetas de débito y crédito en Chile.'
      },
      {
        key: 'cash',
        label: 'Efectivo',
        description: 'Pago en efectivo al recibir o en caja.'
      },
      {
        key: 'transfer',
        label: 'Transferencia Bancaria',
        description: 'Pago por transferencia electrónica.'
      }
    ]
  },
  {
    title: 'Operación y Módulos SaaS',
    items: [
      {
        key: 'kds',
        label: 'Pantalla de Cocina (KDS)',
        description: 'Activa /admin/kds en pantalla completa para cocina.'
      },
      {
        key: 'manualPos',
        label: 'POS Ventas Manuales',
        description: 'Activa /admin/ventas-manuales para pedidos presenciales/telefónicos.'
      },
      {
        key: 'customBuilder',
        label: 'Armador Personalizado (Arma tu Roll)',
        description: 'Habilita constructor interactivo de rolls en storefront y POS.'
      },
      {
        key: 'loyalty',
        label: 'Fidelización y Cumpleaños',
        description: 'Cupones de fidelidad y cumpleaños bajo Ley 21.719.'
      },
      {
        key: 'dteSii',
        label: 'Facturación Electrónica DTE SII',
        description: 'Boleta y Factura electrónica en checkout e historial.'
      },
      {
        key: 'multiLang',
        label: 'Multi-idioma (ES / EN / PT / HT)',
        description: 'Habilita idiomas adicionales configurados para el storefront.'
      }
    ]
  }
];

const LOCALE_OPTIONS: Array<{ code: SupportedLocale; label: string }> = [
  { code: 'es', label: 'Español (ES)' },
  { code: 'en', label: 'English (EN)' },
  { code: 'pt', label: 'Português (PT)' },
  { code: 'ht', label: 'Kreyòl Ayisyen (HT)' }
];

export function SettingsView() {
  const router = useRouter();
  const {
    user,
    canonicalRole,
    isTenantAdminUser,
    branches,
    effectiveBranchId,
    refreshBranches,
    storeStatus,
    refreshStoreStatus
  } = useAdminShell();
  const { tenant, enabledModules, bootstrap, refreshBootstrap } = useBootstrap();
  const { setUserState } = useAuth();
  const { t } = useI18n();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTabKey>('general');

  // ---- Branch Quick Panel State ----
  const targetBranch = useMemo(() => {
    if (effectiveBranchId) {
      return branches.find((b) => b.id === effectiveBranchId);
    }
    if (!isTenantAdminUser) {
      return branches[0];
    }
    return undefined;
  }, [branches, effectiveBranchId, isTenantAdminUser]);

  const [branchPhone, setBranchPhone] = useState('');
  const [branchWhatsapp, setBranchWhatsapp] = useState('');
  const [branchScheduleText, setBranchScheduleText] = useState('');
  const [isTogglingBranchPanic, setIsTogglingBranchPanic] = useState(false);
  const [isSavingBranchContact, setIsSavingBranchContact] = useState(false);
  const [branchContactError, setBranchContactError] = useState<string | null>(null);

  useEffect(() => {
    if (!targetBranch) {
      return;
    }
    setBranchPhone(targetBranch.phone || '');
    setBranchWhatsapp(targetBranch.whatsapp || '');
    setBranchScheduleText(targetBranch.scheduleText || '');
    setBranchContactError(null);
  }, [targetBranch]);

  const handleToggleBranchPanic = async () => {
    if (!targetBranch || isTogglingBranchPanic) {
      return;
    }
    const nextOpen = !targetBranch.isOpen;
    setIsTogglingBranchPanic(true);
    try {
      const res = await storeApi.updateStoreSettings({
        branchId: targetBranch.id,
        isOpen: nextOpen
      });
      await Promise.all([refreshBranches(), refreshStoreStatus(), refreshBootstrap()]);
      showToast(
        res.message ||
          (nextOpen
            ? `Sucursal ${targetBranch.name} abierta para pedidos.`
            : `Sucursal ${targetBranch.name} pausada.`),
        nextOpen ? 'success' : 'warning'
      );
    } catch (err) {
      showToast(
        err instanceof ApiClientError ? err.message : 'No se pudo cambiar el estado de la sucursal.',
        'error'
      );
    } finally {
      setIsTogglingBranchPanic(false);
    }
  };

  const handleSaveBranchContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!targetBranch) {
      return;
    }
    setBranchContactError(null);

    const trimmedPhone = branchPhone.trim();
    const trimmedWhatsapp = branchWhatsapp.trim();

    if (!trimmedPhone) {
      setBranchContactError('El teléfono del local es obligatorio.');
      return;
    }
    if (!trimmedWhatsapp || trimmedWhatsapp.replace(/\D/g, '').length < 8) {
      setBranchContactError('Ingresa un WhatsApp válido (ej. 569XXXXXXXX).');
      return;
    }

    setIsSavingBranchContact(true);
    try {
      const payload = isTenantAdminUser
        ? {
            phone: trimmedPhone,
            whatsapp: trimmedWhatsapp,
            scheduleText: branchScheduleText.trim()
          }
        : {
            phone: trimmedPhone,
            whatsapp: trimmedWhatsapp
          };
      const res = await storeApi.updateBranch(targetBranch.id, payload);
      await Promise.all([refreshBranches(), refreshStoreStatus(), refreshBootstrap()]);
      showToast(res.message || 'Datos de contacto de la sucursal actualizados.', 'success');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'No se pudo actualizar el contacto de la sucursal.';
      setBranchContactError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingBranchContact(false);
    }
  };

  // ---- Global Store Settings & Schedules (TENANT_ADMIN only) ----
  const [openTime, setOpenTime] = useState(storeStatus.openTime || '11:30');
  const [closeTime, setCloseTime] = useState(storeStatus.closeTime || '23:00');
  const [deliveryFixedPrice, setDeliveryFixedPrice] = useState(
    String(storeStatus.deliveryFixedPrice ?? 1500)
  );
  const [weatherSurchargeActive, setWeatherSurchargeActive] = useState(
    Boolean(storeStatus.weatherSurchargeActive)
  );
  const [weatherSurchargeAmount, setWeatherSurchargeAmount] = useState(
    String(storeStatus.weatherSurchargeAmount ?? 500)
  );
  const [junaebAcceptedText, setJunaebAcceptedText] = useState(storeStatus.junaebAcceptedText || '');
  const [isSavingGeneral, setIsSavingGeneral] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    setOpenTime(storeStatus.openTime || '11:30');
    setCloseTime(storeStatus.closeTime || '23:00');
    setDeliveryFixedPrice(String(storeStatus.deliveryFixedPrice ?? 1500));
    setWeatherSurchargeActive(Boolean(storeStatus.weatherSurchargeActive));
    setWeatherSurchargeAmount(String(storeStatus.weatherSurchargeAmount ?? 500));
    setJunaebAcceptedText(storeStatus.junaebAcceptedText || '');
  }, [storeStatus]);

  const handleSaveGeneralSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isTenantAdminUser) {
      return;
    }
    setGeneralError(null);

    if (!openTime.trim() || !closeTime.trim()) {
      setGeneralError('Las horas de apertura y cierre son obligatorias.');
      return;
    }
    const parsedDeliveryPrice = Number.parseFloat(deliveryFixedPrice);
    const parsedWeatherAmount = Number.parseFloat(weatherSurchargeAmount);
    if (!Number.isFinite(parsedDeliveryPrice) || parsedDeliveryPrice < 0) {
      setGeneralError('La tarifa base de referencia debe ser mayor o igual a 0.');
      return;
    }
    if (!Number.isFinite(parsedWeatherAmount) || parsedWeatherAmount < 0) {
      setGeneralError('El recargo climático global debe ser mayor o igual a 0.');
      return;
    }
    if (junaebAcceptedText.trim().length > 1000) {
      setGeneralError('El texto informativo Junaeb / avisos no puede superar 1000 caracteres.');
      return;
    }

    setIsSavingGeneral(true);
    try {
      // IMPORTANT: NEVER send branchId when saving global tenant settings
      const res = await storeApi.updateStoreSettings({
        openTime: openTime.trim(),
        closeTime: closeTime.trim(),
        deliveryFixedPrice: Math.round(parsedDeliveryPrice),
        weatherSurchargeActive,
        weatherSurchargeAmount: Math.round(parsedWeatherAmount),
        junaebAcceptedText: junaebAcceptedText.trim()
      });
      await Promise.all([refreshBootstrap(), refreshStoreStatus(), refreshBranches()]);
      showToast(res.message || 'Horario y ajustes globales guardados.', 'success');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'No se pudieron guardar los ajustes generales.';
      setGeneralError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingGeneral(false);
    }
  };

  // ---- Enabled Modules & Locales (TENANT_ADMIN only) ----
  const [modulesDraft, setModulesDraft] = useState<EnabledModules>(enabledModules);
  const [defaultLocale, setDefaultLocale] = useState<SupportedLocale>(bootstrap.i18n?.defaultLocale ?? 'es');
  const [supportedLocales, setSupportedLocales] = useState<SupportedLocale[]>(
    bootstrap.i18n?.supportedLocales?.length ? bootstrap.i18n.supportedLocales : ['es']
  );
  const [isSavingModules, setIsSavingModules] = useState(false);
  const [modulesError, setModulesError] = useState<string | null>(null);

  useEffect(() => {
    setModulesDraft(enabledModules);
  }, [enabledModules]);

  useEffect(() => {
    const defLoc = bootstrap.i18n?.defaultLocale ?? 'es';
    const supLocs = bootstrap.i18n?.supportedLocales?.length ? bootstrap.i18n.supportedLocales : [defLoc];
    setDefaultLocale(defLoc);
    setSupportedLocales(supLocs.includes(defLoc) ? supLocs : [defLoc, ...supLocs]);
  }, [bootstrap.i18n]);

  const handleToggleModule = (key: keyof EnabledModules) => {
    setModulesDraft((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleDefaultLocaleChange = (nextDefault: SupportedLocale) => {
    setDefaultLocale(nextDefault);
    setSupportedLocales((prev) => (prev.includes(nextDefault) ? prev : [nextDefault, ...prev]));
  };

  const handleToggleSupportedLocale = (localeCode: SupportedLocale) => {
    setSupportedLocales((prev) => {
      if (localeCode === defaultLocale) {
        return prev;
      }
      if (prev.includes(localeCode)) {
        const next = prev.filter((item) => item !== localeCode);
        return next.length > 0 ? next : [defaultLocale];
      }
      return [...prev, localeCode];
    });
  };

  const handleSaveModules = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isTenantAdminUser) {
      return;
    }
    setModulesError(null);

    const ensuredLocales = supportedLocales.includes(defaultLocale)
      ? supportedLocales
      : [defaultLocale, ...supportedLocales];

    if (ensuredLocales.length === 0) {
      setModulesError('Debe existir al menos un idioma habilitado.');
      return;
    }

    setIsSavingModules(true);
    try {
      const res = await storeApi.updateStoreSettings({
        enabledModulesJson: {
          delivery: modulesDraft.delivery,
          pickup: modulesDraft.pickup,
          mercadopago: modulesDraft.mercadopago,
          transbank: modulesDraft.transbank,
          cash: modulesDraft.cash,
          transfer: modulesDraft.transfer,
          dteSii: modulesDraft.dteSii,
          loyalty: modulesDraft.loyalty,
          customBuilder: modulesDraft.customBuilder,
          manualPos: modulesDraft.manualPos,
          kds: modulesDraft.kds,
          multiLang: modulesDraft.multiLang,
          defaultLocale,
          supportedLocales: ensuredLocales
        }
      });
      await Promise.all([refreshBootstrap(), refreshStoreStatus(), refreshBranches()]);
      showToast(res.message || 'Módulos e idiomas actualizados correctamente.', 'success');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'No se pudieron actualizar los módulos.';
      setModulesError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingModules(false);
    }
  };

  // ---- Inline Change Password Card (All admin panel roles) ----
  const currentPassId = useId();
  const newPassId = useId();
  const confirmPassId = useId();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const handleInlinePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);

    if (!currentPassword) {
      setPasswordError('Ingresa tu contraseña actual.');
      return;
    }
    if (!STRONG_PASSWORD_REGEX.test(newPassword)) {
      setPasswordError(PASSWORD_POLICY_HINT);
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('La nueva contraseña debe ser diferente a la actual.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await adminApi.changeAdminPassword({
        currentPassword,
        newPassword
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(
        res.message || 'Contraseña actualizada. Inicia sesión nuevamente con tu nueva clave.',
        'success'
      );
      if (res.sessionRevoked) {
        setUserState(null, false);
        router.replace('/admin/login');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'INVALID_CURRENT_PASSWORD') {
          setPasswordError('La contraseña actual es incorrecta.');
        } else if (err.code === 'SAME_PASSWORD') {
          setPasswordError('La nueva contraseña debe ser distinta a la actual.');
        } else {
          setPasswordError(err.message);
        }
      } else {
        setPasswordError(t('common.errorGeneric'));
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + delta + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    const nextTab = SETTINGS_TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.key);
    }
  };

  const meetsPasswordPolicy = STRONG_PASSWORD_REGEX.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  return (
    <div className="space-y-6">
      {/* Page Overview Banner */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-[var(--text-main)]">Configuración e Integraciones</h2>
              <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-main)]">
                {ROLE_LABELS[canonicalRole]}
              </span>
            </div>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Organización: <span className="font-semibold text-[var(--text-main)]">{tenant.name}</span> (
              <span className="font-mono text-xs">{tenant.slug}</span>) · Plan{' '}
              <span className="font-semibold uppercase text-[var(--text-main)]">{tenant.planCode}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-1.5">
              <Clock className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>
                Horario cadena: {storeStatus.openTime} - {storeStatus.closeTime} (America/Santiago)
              </span>
            </span>
          </div>
        </div>
      </section>

      {/* Branch Quick Panel: visible for BRANCH_ADMIN OR when TENANT_ADMIN selects a specific branch */}
      {(!isTenantAdminUser || effectiveBranchId !== '') && (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
          {!targetBranch ? (
            <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
              <AlertCircle className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
              <span>No se encontró una sucursal asignada para administrar.</span>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                    <Store className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-[var(--text-main)]">
                      Panel Rápido — {targetBranch.name}
                    </h3>
                    <p className="text-sm text-[var(--text-muted)]">
                      Controles operativos esenciales de la sucursal sin alterar ajustes globales de la
                      cadena.
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-[var(--radius-full)] px-3 py-1 text-xs font-bold ${
                    targetBranch.isOpen
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      targetBranch.isOpen ? 'bg-[var(--color-success)]' : 'bg-[var(--color-danger)]'
                    }`}
                  />
                  {targetBranch.isOpen ? 'Local Abierto' : 'Ventas Pausadas'}
                </span>
              </div>

              {/* Panic Switch + Quick Links */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                  <div>
                    <p className="text-sm font-bold text-[var(--text-main)]">
                      Estado Operativo de la Sucursal (Switch de Pánico)
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Pausa o reanuda de inmediato los pedidos online de este local sin afectar otras
                      sucursales.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={targetBranch.isOpen}
                    aria-label={`Alternar estado operativo de ${targetBranch.name}`}
                    disabled={isTogglingBranchPanic}
                    onClick={() => void handleToggleBranchPanic()}
                    className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-60 ${
                      targetBranch.isOpen
                        ? 'border-[var(--color-success)] bg-[var(--color-success)]'
                        : 'border-[var(--color-danger)] bg-[var(--color-danger)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        targetBranch.isOpen ? 'translate-x-7' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Accesos Directos Operativos
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/admin/kanban"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <ShoppingBag className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                      <span>Pedidos en Vivo</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    </Link>

                    {enabledModules.manualPos !== false && (
                      <Link
                        href="/admin/ventas-manuales"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                      >
                        <Store className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                        <span>Registrar Venta</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      </Link>
                    )}

                    <Link
                      href="/admin/productos"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <Package className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                      <span>Stock de mi Local</span>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </div>

              {/* Contact Form + Readonly Branch Metadata */}
              <div className="grid gap-5 lg:grid-cols-2">
                <form
                  onSubmit={handleSaveBranchContact}
                  className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
                  noValidate
                >
                  <div className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                    <h4 className="text-sm font-bold text-[var(--text-main)]">
                      Contacto de Emergencia de la Sucursal
                    </h4>
                  </div>

                  {branchContactError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{branchContactError}</span>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">
                        Teléfono del Local *
                      </label>
                      <input
                        type="text"
                        value={branchPhone}
                        onChange={(e) => setBranchPhone(e.target.value)}
                        required
                        placeholder="+56 2 2345 6789"
                        className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">
                        WhatsApp del Local (569XXXXXXXX) *
                      </label>
                      <input
                        type="text"
                        value={branchWhatsapp}
                        onChange={(e) => setBranchWhatsapp(e.target.value)}
                        required
                        placeholder="56912345678"
                        className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">
                      Horario Descriptivo del Local
                      {!isTenantAdminUser && (
                        <span className="ml-1.5 font-normal text-[var(--text-muted)]">
                          (solo lectura para Admin Local)
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={branchScheduleText}
                      onChange={(e) => setBranchScheduleText(e.target.value)}
                      readOnly={!isTenantAdminUser}
                      disabled={!isTenantAdminUser}
                      placeholder="Lun-Dom 11:30 a 23:00"
                      className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] disabled:cursor-not-allowed disabled:opacity-70"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSavingBranchContact}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                    >
                      {isSavingBranchContact ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>Guardar Contacto de Sucursal</span>
                    </button>
                  </div>
                </form>

                <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                    <h4 className="text-sm font-bold text-[var(--text-main)]">Ficha de tu Sucursal</h4>
                  </div>

                  <dl className="space-y-2.5 text-xs">
                    <div className="flex items-start gap-2">
                      <MapPin
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <div>
                        <dt className="font-semibold text-[var(--text-muted)]">Comuna y Dirección</dt>
                        <dd className="mt-0.5 text-sm font-medium text-[var(--text-main)]">
                          {targetBranch.commune} — {targetBranch.address}
                        </dd>
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <Clock
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <div>
                        <dt className="font-semibold text-[var(--text-muted)]">Horario</dt>
                        <dd className="mt-0.5 text-sm font-medium text-[var(--text-main)]">
                          {targetBranch.scheduleText || '—'}
                        </dd>
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <Truck
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <div>
                        <dt className="font-semibold text-[var(--text-muted)]">Tarifa Delivery</dt>
                        <dd className="mt-0.5 text-sm font-medium text-[var(--text-main)]">
                          Base {formatCLP(targetBranch.deliveryBaseFee ?? 1500)} (
                          {targetBranch.deliveryBaseRadiusKm ?? 3} km) · +
                          {formatCLP(targetBranch.deliveryExtraPerKm ?? 400)}/km · Máx.{' '}
                          {targetBranch.deliveryMaxRadiusKm ?? 12} km
                        </dd>
                      </div>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TENANT_ADMIN Tabbed Configuration Suite */}
      {isTenantAdminUser && (
        <div className="space-y-5">
          <div
            role="tablist"
            aria-label="Secciones de configuración del tenant"
            className="flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-sm)]"
          >
            {SETTINGS_TABS.map((tab, index) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  id={`settings-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`settings-panel-${tab.key}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveTab(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] px-3.5 text-xs font-semibold transition-colors sm:text-sm ${
                    isSelected
                      ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div
            id={`settings-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeTab}`}
          >
            {activeTab === 'general' && (
              <div className="space-y-6">
                {/* Global Schedules & Fees */}
                <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
                  <div className="mb-5 flex items-start gap-3 border-b border-[var(--border-color)] pb-4">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                      <Clock className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-[var(--text-main)]">
                        Configuración General de la Cadena (America/Santiago)
                      </h3>
                      <p className="text-sm text-[var(--text-muted)]">
                        Define horario oficial de atención, tarifa de referencia, contingencia climática
                        global y avisos públicos.
                      </p>
                    </div>
                  </div>

                  {generalError && (
                    <div
                      role="alert"
                      className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{generalError}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveGeneralSettings} className="space-y-5" noValidate>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                          Hora de Apertura *
                        </label>
                        <input
                          type="time"
                          value={openTime}
                          onChange={(e) => setOpenTime(e.target.value)}
                          required
                          className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                          Hora de Cierre *
                        </label>
                        <input
                          type="time"
                          value={closeTime}
                          onChange={(e) => setCloseTime(e.target.value)}
                          required
                          className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                          Tarifa Base de Referencia ($ CLP) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={100}
                          value={deliveryFixedPrice}
                          onChange={(e) => setDeliveryFixedPrice(e.target.value)}
                          required
                          className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                          Recargo Clima Global ($ CLP)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={50}
                          value={weatherSurchargeAmount}
                          onChange={(e) => setWeatherSurchargeAmount(e.target.value)}
                          className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                        />
                      </div>
                    </div>

                    <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={weatherSurchargeActive}
                          onChange={(e) => setWeatherSurchargeActive(e.target.checked)}
                          className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                        />
                        <div>
                          <span className="block text-sm font-bold text-[var(--text-main)]">
                            Tarifa Clima / Contingencia (Global)
                          </span>
                          <span className="block text-xs text-[var(--text-muted)]">
                            Suma recargo temporal por lluvia o alta demanda en todas las sucursales.
                          </span>
                        </div>
                      </label>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                        Aviso Público / Tarjeta Junaeb (máx. 1000 caracteres)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={junaebAcceptedText}
                        onChange={(e) => setJunaebAcceptedText(e.target.value)}
                        placeholder="Ej. Sí, aceptamos tarjeta Junaeb en mesón."
                        className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-sm text-[var(--text-main)]"
                      />
                    </div>

                    <div className="flex justify-end border-t border-[var(--border-color)] pt-4">
                      <button
                        type="submit"
                        disabled={isSavingGeneral}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                      >
                        {isSavingGeneral ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Guardar Horario y Ajustes Generales</span>
                      </button>
                    </div>
                  </form>
                </section>

                {/* Enabled Modules & Multi-Language Config */}
                <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
                  <div className="mb-5 flex items-start gap-3 border-b border-[var(--border-color)] pb-4">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                      <Layers className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-[var(--text-main)]">
                        Módulos Habilitados e Idiomas (enabledModulesJson)
                      </h3>
                      <p className="text-sm text-[var(--text-muted)]">
                        Activa o desactiva canales, pagos, KDS, POS manual e idiomas en vivo sin reiniciar el
                        servidor.
                      </p>
                    </div>
                  </div>

                  {modulesError && (
                    <div
                      role="alert"
                      className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{modulesError}</span>
                    </div>
                  )}

                  {(!modulesDraft.kds || !modulesDraft.manualPos) && (
                    <div
                      role="status"
                      className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-4 py-3 text-xs text-[var(--color-warning)]"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        Desactivar KDS o POS Manual ocultará sus rutas en la barra lateral y bloqueará el
                        acceso inmediatamente al guardar.
                      </span>
                    </div>
                  )}

                  <form onSubmit={handleSaveModules} className="space-y-6" noValidate>
                    {MODULE_GROUPS.map((group) => (
                      <div key={group.title}>
                        <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          {group.title}
                        </h4>
                        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                          {group.items.map((item) => {
                            const checked = modulesDraft[item.key];
                            return (
                              <label
                                key={item.key}
                                className={`flex cursor-pointer items-start justify-between gap-3 rounded-[var(--radius-md)] border p-3.5 transition-colors ${
                                  checked
                                    ? 'border-[var(--color-primary)]/40 bg-[var(--bg-main)]'
                                    : 'border-[var(--border-color)] bg-[var(--bg-surface)] opacity-80'
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="block text-sm font-semibold text-[var(--text-main)]">
                                    {item.label}
                                  </span>
                                  <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                                    {item.description}
                                  </span>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => handleToggleModule(item.key)}
                                  className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {/* Locale Configuration */}
                    <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                      <div className="mb-3 flex items-center gap-2">
                        <Globe className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden="true" />
                        <h4 className="text-sm font-bold text-[var(--text-main)]">
                          Configuración de Idiomas (Storefront)
                        </h4>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        <div>
                          <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                            Idioma Predeterminado
                          </label>
                          <select
                            value={defaultLocale}
                            onChange={(e) => handleDefaultLocaleChange(e.target.value as SupportedLocale)}
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                          >
                            {LOCALE_OPTIONS.map((opt) => (
                              <option key={opt.code} value={opt.code}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <span className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                            Idiomas Soportados (mínimo 1, incluye predeterminado)
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            {LOCALE_OPTIONS.map((opt) => {
                              const isDefault = opt.code === defaultLocale;
                              const isChecked = supportedLocales.includes(opt.code);
                              return (
                                <label
                                  key={opt.code}
                                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={isDefault}
                                    onChange={() => handleToggleSupportedLocale(opt.code)}
                                    className="h-4 w-4 accent-[var(--color-primary)]"
                                  />
                                  <span>
                                    {opt.label}
                                    {isDefault ? ' (Base)' : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end border-t border-[var(--border-color)] pt-4">
                      <button
                        type="submit"
                        disabled={isSavingModules}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
                      >
                        {isSavingModules ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Guardar Módulos e Idiomas</span>
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}

            {activeTab === 'branding' && <BrandingSettingsPanel />}
            {activeTab === 'integrations' && <IntegrationsPanel />}
            {activeTab === 'email' && <EmailDiagnosticsPanel />}
            {activeTab === 'faqs' && <FaqCmsPanel />}
            {activeTab === 'policies' && <LegalPoliciesCmsPanel />}
          </div>
        </div>
      )}

      {/* Dedicated Inline "Cambiar contraseña" Card — visible for ALL authorized roles on /admin/configuracion */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-lg font-bold text-[var(--text-main)]">
                Seguridad de Cuenta — Cambiar contraseña
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                Actualiza la contraseña de{' '}
                <span className="font-semibold text-[var(--text-main)]">{user.email}</span>. Al confirmar se
                revocarán las sesiones activas por seguridad.
              </p>
            </div>
          </div>
        </div>

        {passwordError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{passwordError}</span>
          </div>
        )}

        <form onSubmit={handleInlinePasswordSubmit} className="space-y-4" noValidate>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label
                htmlFor={currentPassId}
                className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
              >
                Contraseña actual *
              </label>
              <div className="relative">
                <input
                  id={currentPassId}
                  type={showCurrentPass ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  disabled={isChangingPassword}
                  placeholder="Tu contraseña actual"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPass((prev) => !prev)}
                  aria-label={showCurrentPass ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                  className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showCurrentPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor={newPassId}
                className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
              >
                Nueva contraseña *
              </label>
              <div className="relative">
                <input
                  id={newPassId}
                  type={showNewPass ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  disabled={isChangingPassword}
                  placeholder="Mínimo 8 caracteres"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((prev) => !prev)}
                  aria-label={showNewPass ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                  className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showNewPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor={confirmPassId}
                className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
              >
                Confirmar nueva contraseña *
              </label>
              <div className="relative">
                <input
                  id={confirmPassId}
                  type={showConfirmPass ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  disabled={isChangingPassword}
                  placeholder="Repite la nueva contraseña"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((prev) => !prev)}
                  aria-label={showConfirmPass ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                  className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showConfirmPass ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p
                className={`flex items-center gap-1.5 text-xs ${
                  newPassword.length === 0
                    ? 'text-[var(--text-muted)]'
                    : meetsPasswordPolicy
                      ? 'text-[var(--color-success)]'
                      : 'text-[var(--color-warning)]'
                }`}
              >
                {meetsPasswordPolicy && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{PASSWORD_POLICY_HINT}</span>
              </p>
              {confirmPassword.length > 0 && !passwordsMatch && (
                <p className="text-xs text-[var(--color-danger)]">Las contraseñas ingresadas no coinciden.</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {isChangingPassword ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Cambiar contraseña</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
