'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Loader2,
  Lock,
  Plug,
  RefreshCw,
  Save,
  Trash2,
  Webhook,
  X
} from 'lucide-react';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ApiClientError } from '@/lib/api/client';
import { integrationsApi } from '@/lib/api/integrations';
import { formatChileanRutDisplay, isValidChileanRut } from '@/lib/chilean-validators';
import type {
  IntegrationMode,
  IntegrationProvider,
  TenantIntegrationDto,
  UpsertIntegrationRequest,
  WebhookEventDto,
  WebhookEventStatus,
  WebhookProvider
} from '@/types/api';
import { useAdminShell } from './AdminContext';
import { formatSantiagoDateTime, INTEGRATION_PROVIDER_META } from './admin-labels';

const ALL_PROVIDERS: IntegrationProvider[] = [
  'MERCADOPAGO',
  'TRANSBANK',
  'GOOGLE_MAPS',
  'RESEND_SMTP',
  'DTE_SII'
];

interface PublicFieldSpec {
  key: string;
  label: string;
  type: 'text' | 'email' | 'url' | 'number' | 'select' | 'boolean';
  placeholder?: string;
  hint?: string;
  options?: Array<{ value: string; label: string }>;
  nestedIn?: 'emisor';
}

interface SecretFieldSpec {
  key: string;
  label: string;
  multiline?: boolean;
  hint?: string;
}

const PROVIDER_PUBLIC_FIELDS: Record<IntegrationProvider, PublicFieldSpec[]> = {
  MERCADOPAGO: [
    { key: 'publicKey', label: 'Public Key', type: 'text', placeholder: 'APP_USR-...' },
    {
      key: 'statementDescriptor',
      label: 'Nombre en cartola (máx. 16)',
      type: 'text',
      placeholder: 'ROLLSANDROLLS'
    },
    {
      key: 'testPayerEmail',
      label: 'Email pagador sandbox (opcional)',
      type: 'email',
      placeholder: 'test_user@testuser.com'
    },
    {
      key: 'webhookBaseUrl',
      label: 'URL base Webhook (HTTPS)',
      type: 'url',
      placeholder: 'https://api.tudominio.cl'
    }
  ],
  TRANSBANK: [
    {
      key: 'commerceCode',
      label: 'Código de Comercio (público)',
      type: 'text',
      placeholder: '597055555532'
    }
  ],
  GOOGLE_MAPS: [
    {
      key: 'googleMapsPublicKey',
      label: 'Google Maps Browser API Key',
      type: 'text',
      placeholder: 'AIzaSy...'
    },
    {
      key: 'country',
      label: 'País ISO (2 letras)',
      type: 'text',
      placeholder: 'cl'
    }
  ],
  RESEND_SMTP: [
    {
      key: 'transport',
      label: 'Transporte activo',
      type: 'select',
      options: [
        { value: '', label: 'Automático según credenciales' },
        { value: 'resend', label: 'Resend API' },
        { value: 'smtp', label: 'SMTP Personalizado' }
      ]
    },
    {
      key: 'emailFrom',
      label: 'Remitente (From)',
      type: 'text',
      placeholder: 'Pedidos <pedidos@tudominio.cl>'
    },
    {
      key: 'replyTo',
      label: 'Responder a (Reply-To)',
      type: 'email',
      placeholder: 'contacto@tudominio.cl'
    },
    {
      key: 'emailDomain',
      label: 'Dominio de correo para DNS',
      type: 'text',
      placeholder: 'tudominio.cl'
    },
    { key: 'smtpHost', label: 'SMTP Host', type: 'text', placeholder: 'smtp.gmail.com' },
    { key: 'smtpPort', label: 'SMTP Puerto', type: 'number', placeholder: '465' },
    { key: 'smtpSecure', label: 'Usar TLS/SSL (smtpSecure)', type: 'boolean' },
    { key: 'smtpUser', label: 'SMTP Usuario', type: 'text', placeholder: 'usuario@tudominio.cl' }
  ],
  DTE_SII: [
    {
      key: 'dteProvider',
      label: 'Proveedor DTE SII',
      type: 'select',
      options: [
        { value: '', label: 'Seleccionar proveedor' },
        { value: 'openfactura', label: 'OpenFactura (Haulmer)' },
        { value: 'simpleapi', label: 'SimpleAPI' },
        { value: 'libredte', label: 'LibreDTE' }
      ]
    },
    {
      key: 'apiBaseUrl',
      label: 'URL Base API (HTTPS)',
      type: 'url',
      placeholder: 'https://dev-api.haulmer.com/v2/dte'
    },
    {
      key: 'rut',
      label: 'RUT Emisor * (si envías datos tributarios)',
      type: 'text',
      placeholder: '76.123.456-7',
      nestedIn: 'emisor'
    },
    {
      key: 'rznSoc',
      label: 'Razón Social *',
      type: 'text',
      placeholder: 'Mi Empresa SpA',
      nestedIn: 'emisor'
    },
    {
      key: 'giro',
      label: 'Giro Comercial *',
      type: 'text',
      placeholder: 'Restaurantes y comida rápida',
      nestedIn: 'emisor'
    },
    {
      key: 'acteco',
      label: 'Código ACTECO',
      type: 'number',
      placeholder: '561000',
      nestedIn: 'emisor'
    },
    {
      key: 'dirOrigen',
      label: 'Dirección Casa Matriz *',
      type: 'text',
      placeholder: 'Av. Providencia 1234',
      nestedIn: 'emisor'
    },
    {
      key: 'cmnaOrigen',
      label: 'Comuna Emisor *',
      type: 'text',
      placeholder: 'Providencia',
      nestedIn: 'emisor'
    },
    {
      key: 'cdgSIISucur',
      label: 'Código Sucursal SII (opcional)',
      type: 'text',
      placeholder: '123456',
      nestedIn: 'emisor'
    },
    {
      key: 'resolutionNumber',
      label: 'N° Resolución SII (opcional)',
      type: 'text',
      placeholder: '80',
      nestedIn: 'emisor'
    },
    {
      key: 'resolutionDate',
      label: 'Fecha Resolución SII (YYYY-MM-DD)',
      type: 'text',
      placeholder: '2024-01-15',
      nestedIn: 'emisor'
    }
  ]
};

const PROVIDER_SECRET_FIELDS: Record<IntegrationProvider, SecretFieldSpec[]> = {
  MERCADOPAGO: [
    { key: 'accessToken', label: 'Access Token' },
    { key: 'webhookSecret', label: 'Webhook Secret (HMAC)' }
  ],
  TRANSBANK: [
    { key: 'apiKey', label: 'Api Key Secret (Tbk-Api-Key-Secret)' },
    { key: 'commerceCode', label: 'Código de Comercio (override secreto opcional)' }
  ],
  GOOGLE_MAPS: [{ key: 'googleMapsServerKey', label: 'Google Maps Server API Key' }],
  RESEND_SMTP: [
    { key: 'resendApiKey', label: 'Resend API Key' },
    { key: 'smtpPass', label: 'Contraseña / App Password SMTP' }
  ],
  DTE_SII: [
    { key: 'apiKey', label: 'API Key Proveedor DTE' },
    { key: 'certificatePassword', label: 'Contraseña Certificado Digital' },
    { key: 'certificateBase64', label: 'Certificado Digital (.pfx Base64)', multiline: true },
    { key: 'cafBoletaXml', label: 'CAF Boleta Electrónica (XML)', multiline: true },
    { key: 'cafFacturaXml', label: 'CAF Factura Electrónica (XML)', multiline: true }
  ]
};

function asPlainRecord(val: unknown): Record<string, unknown> {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return {};
}

function readPublicString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  return '';
}

function isWebhookStatusBadgeClass(status: WebhookEventStatus): string {
  switch (status) {
    case 'PROCESSED':
      return 'bg-[var(--color-success-bg)] text-[var(--color-success)]';
    case 'FAILED':
      return 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]';
    case 'IGNORED':
      return 'bg-[var(--bg-elevated)] text-[var(--text-muted)]';
    case 'RECEIVED':
    default:
      return 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]';
  }
}

export function IntegrationsPanel() {
  const { branches } = useAdminShell();
  const { refreshBootstrap } = useBootstrap();
  const { showToast } = useToast();

  const [integrations, setIntegrations] = useState<TenantIntegrationDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [vaultMissingKeyBanner, setVaultMissingKeyBanner] = useState(false);

  // Active editor state
  const [editingProvider, setEditingProvider] = useState<IntegrationProvider | null>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [editorBranchId, setEditorBranchId] = useState<string>('');
  const [editorMode, setEditorMode] = useState<IntegrationMode>('SANDBOX');
  const [editorActive, setEditorActive] = useState(true);
  const [publicValues, setPublicValues] = useState<Record<string, string>>({});
  const [publicBooleans, setPublicBooleans] = useState<Record<string, boolean>>({});
  const [emisorValues, setEmisorValues] = useState<Record<string, string>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [clearSecrets, setClearSecrets] = useState<Record<string, boolean>>({});
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [configuredKeys, setConfiguredKeys] = useState<string[]>([]);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Webhook logs state
  const [webhookProviderFilter, setWebhookProviderFilter] = useState<WebhookProvider | ''>('');
  const [webhookStatusFilter, setWebhookStatusFilter] = useState<WebhookEventStatus | ''>('');
  const [webhookLimit, setWebhookLimit] = useState<number>(25);
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventDto[]>([]);
  const [webhooksLoading, setWebhooksLoading] = useState(true);
  const [webhooksError, setWebhooksError] = useState<string | null>(null);
  const [expandedWebhookId, setExpandedWebhookId] = useState<string | null>(null);

  const loadIntegrations = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await integrationsApi.listIntegrations();
      setIntegrations(res.integrations ?? []);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TENANT_SECRETS_KEY_MISSING') {
        setVaultMissingKeyBanner(true);
      }
      setLoadError(err instanceof ApiClientError ? err.message : 'No se pudieron cargar las integraciones.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadWebhookEvents = useCallback(async () => {
    setWebhooksLoading(true);
    setWebhooksError(null);
    try {
      const res = await integrationsApi.listWebhookEvents({
        provider: webhookProviderFilter || undefined,
        status: webhookStatusFilter || undefined,
        limit: webhookLimit
      });
      setWebhookEvents(res.events ?? []);
    } catch (err) {
      setWebhooksError(
        err instanceof ApiClientError ? err.message : 'No se pudo cargar el registro de eventos webhook.'
      );
    } finally {
      setWebhooksLoading(false);
    }
  }, [webhookProviderFilter, webhookStatusFilter, webhookLimit]);

  useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  useEffect(() => {
    void loadWebhookEvents();
  }, [loadWebhookEvents]);

  const openEditorForRecord = (provider: IntegrationProvider, existing: TenantIntegrationDto | null) => {
    setEditingProvider(provider);
    setEditingRecordId(existing?.id ?? null);
    setEditorBranchId(existing?.branchId ?? '');
    setEditorMode(existing?.mode ?? 'SANDBOX');
    setEditorActive(existing?.isActive ?? true);
    setConfiguredKeys(existing?.configuredSecretKeys ?? []);
    setEditorError(null);
    setConfirmDeleteId(null);

    const pub = asPlainRecord(existing?.configPublicJson);
    const nextPub: Record<string, string> = {};
    const nextBools: Record<string, boolean> = {};
    const nextEmisor: Record<string, string> = {};

    const specs = PROVIDER_PUBLIC_FIELDS[provider];
    const emisorObj = asPlainRecord(pub.emisor);

    for (const spec of specs) {
      if (spec.nestedIn === 'emisor') {
        nextEmisor[spec.key] = readPublicString(emisorObj, spec.key);
      } else if (spec.type === 'boolean') {
        nextBools[spec.key] = pub[spec.key] === true;
      } else {
        nextPub[spec.key] = readPublicString(pub, spec.key);
      }
    }

    setPublicValues(nextPub);
    setPublicBooleans(nextBools);
    setEmisorValues(nextEmisor);
    setSecretValues({});
    setClearSecrets({});
    setShowSecrets({});
  };

  const closeEditor = () => {
    setEditingProvider(null);
    setEditingRecordId(null);
    setEditorError(null);
    setConfirmDeleteId(null);
  };

  const handleSaveIntegration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingProvider) {
      return;
    }
    setEditorError(null);

    const specs = PROVIDER_PUBLIC_FIELDS[editingProvider];
    const configPublicJson: Record<string, unknown> = {};

    for (const spec of specs) {
      if (spec.nestedIn === 'emisor') {
        continue;
      }
      if (spec.type === 'boolean') {
        if (publicBooleans[spec.key] !== undefined) {
          configPublicJson[spec.key] = Boolean(publicBooleans[spec.key]);
        }
        continue;
      }
      const raw = (publicValues[spec.key] ?? '').trim();
      if (!raw) {
        continue;
      }
      if (spec.type === 'number') {
        const num = Number.parseInt(raw, 10);
        if (!Number.isFinite(num) || num < 1) {
          setEditorError(`El campo "${spec.label}" debe ser un número entero positivo.`);
          return;
        }
        configPublicJson[spec.key] = num;
      } else if (spec.key === 'country') {
        if (!/^[a-zA-Z]{2}$/.test(raw)) {
          setEditorError('El código de país debe tener exactamente 2 letras (ej. cl).');
          return;
        }
        configPublicJson[spec.key] = raw.toLowerCase();
      } else {
        configPublicJson[spec.key] = raw;
      }
    }

    if (editingProvider === 'DTE_SII') {
      const hasAnyEmisorValue = Object.values(emisorValues).some((v) => v.trim().length > 0);
      if (hasAnyEmisorValue) {
        const rut = (emisorValues.rut ?? '').trim();
        const rznSoc = (emisorValues.rznSoc ?? '').trim();
        const giro = (emisorValues.giro ?? '').trim();
        const dirOrigen = (emisorValues.dirOrigen ?? '').trim();
        const cmnaOrigen = (emisorValues.cmnaOrigen ?? '').trim();

        if (!rut || !rznSoc || !giro || !dirOrigen || !cmnaOrigen) {
          setEditorError(
            'Si configuras datos del emisor DTE, debes completar RUT, Razón Social, Giro, Dirección y Comuna.'
          );
          return;
        }
        if (!isValidChileanRut(rut)) {
          setEditorError('El RUT del emisor DTE no es válido (verifica dígito verificador Mod-11).');
          return;
        }

        const emisorPayload: Record<string, unknown> = {
          rut: formatChileanRutDisplay(rut),
          rznSoc,
          giro,
          dirOrigen,
          cmnaOrigen
        };

        const actecoRaw = (emisorValues.acteco ?? '').trim();
        if (actecoRaw) {
          const actecoNum = Number.parseInt(actecoRaw, 10);
          if (!Number.isFinite(actecoNum) || actecoNum < 1 || actecoNum > 999999) {
            setEditorError('El código ACTECO debe ser un entero entre 1 y 999999.');
            return;
          }
          emisorPayload.acteco = actecoNum;
        }
        if ((emisorValues.cdgSIISucur ?? '').trim()) {
          emisorPayload.cdgSIISucur = emisorValues.cdgSIISucur?.trim();
        }
        if ((emisorValues.resolutionNumber ?? '').trim()) {
          emisorPayload.resolutionNumber = emisorValues.resolutionNumber?.trim();
        }
        if ((emisorValues.resolutionDate ?? '').trim()) {
          emisorPayload.resolutionDate = emisorValues.resolutionDate?.trim();
        }
        configPublicJson.emisor = emisorPayload;
      }
    }

    // Build secrets patch: omit untouched blank keys; send null only when explicitly marked for deletion
    const secretsPatch: Record<string, string | null> = {};
    for (const secretSpec of PROVIDER_SECRET_FIELDS[editingProvider]) {
      if (clearSecrets[secretSpec.key]) {
        secretsPatch[secretSpec.key] = null;
      } else {
        const rawSecret = (secretValues[secretSpec.key] ?? '').trim();
        if (rawSecret.length > 0) {
          secretsPatch[secretSpec.key] = rawSecret;
        }
      }
    }

    const requestBody: UpsertIntegrationRequest = {
      branchId: editorBranchId ? editorBranchId : null,
      mode: editorMode,
      isActive: editorActive,
      configPublicJson: Object.keys(configPublicJson).length > 0 ? configPublicJson : undefined,
      secrets: Object.keys(secretsPatch).length > 0 ? secretsPatch : undefined
    };

    setIsSaving(true);
    try {
      const res = await integrationsApi.upsertIntegration(editingProvider, requestBody);
      showToast(
        res.message || `Integración ${INTEGRATION_PROVIDER_META[editingProvider].label} guardada.`,
        'success'
      );
      await Promise.all([loadIntegrations(), refreshBootstrap()]);
      closeEditor();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TENANT_SECRETS_KEY_MISSING') {
        setVaultMissingKeyBanner(true);
      }
      const msg = err instanceof ApiClientError ? err.message : 'No se pudo guardar la integración.';
      setEditorError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteIntegration = async (id: string) => {
    setIsDeleting(true);
    try {
      const res = await integrationsApi.deleteIntegration(id);
      showToast(res.message || 'Integración eliminada.', 'success');
      setConfirmDeleteId(null);
      if (editingRecordId === id) {
        closeEditor();
      }
      await Promise.all([loadIntegrations(), refreshBootstrap()]);
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : 'No se pudo eliminar la integración.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const getBranchName = (branchId: string | null): string => {
    if (!branchId) {
      return 'Global (Toda la cadena)';
    }
    const found = branches.find((b) => b.id === branchId);
    return found ? `${found.name} (${found.commune})` : `Sucursal ${branchId}`;
  };

  return (
    <div className="space-y-6">
      {/* Vault Missing Key Banner */}
      {vaultMissingKeyBanner && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] p-4 text-sm text-[var(--color-danger)]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Bóveda de secretos sin llave maestra (TENANT_SECRETS_KEY)</p>
            <p className="mt-0.5 text-xs">
              El servidor backend reportó código <code>503 TENANT_SECRETS_KEY_MISSING</code>. Configura la
              variable de entorno en el servidor antes de cifrar credenciales privadas.
            </p>
          </div>
        </div>
      )}

      {/* Vault Overview & Provider Cards */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <Plug className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Bóveda de Integraciones y Credenciales (AES-256-GCM)
              </h2>
              <p className="text-sm text-[var(--text-muted)]">
                Configura pasarelas de pago, mapas, correo transaccional y facturación SII por tenant o
                sucursal.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadIntegrations()}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Recargar</span>
          </button>
        </div>

        {loadError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span>Cargando bóveda de integraciones...</span>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {ALL_PROVIDERS.map((provider) => {
              const meta = INTEGRATION_PROVIDER_META[provider];
              const providerRecords = integrations.filter((item) => item.provider === provider);
              const primaryRecord =
                providerRecords.find((r) => r.branchId === null) ?? providerRecords[0] ?? null;

              return (
                <div
                  key={provider}
                  className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-main)]">{meta.label}</h3>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">{meta.description}</p>
                      </div>

                      {primaryRecord ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-0.5 text-xs font-semibold ${
                            primaryRecord.isActive
                              ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {primaryRecord.isActive ? 'Activa' : 'Inactiva'}
                        </span>
                      ) : (
                        <span className="inline-flex rounded-[var(--radius-full)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-muted)]">
                          Sin configurar
                        </span>
                      )}
                    </div>

                    {providerRecords.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {providerRecords.map((rec) => (
                          <div
                            key={rec.id}
                            className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-[var(--text-main)]">
                                  {getBranchName(rec.branchId)}
                                </span>
                                <span
                                  className={`rounded-[var(--radius-sm)] px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                    rec.mode === 'PRODUCTION'
                                      ? 'bg-[var(--color-primary)]/15 text-[var(--color-primary-text)]'
                                      : 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                                  }`}
                                >
                                  {rec.mode}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditorForRecord(provider, rec)}
                                  className="inline-flex min-h-[34px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                                >
                                  Editar
                                </button>
                                {confirmDeleteId === rec.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteIntegration(rec.id)}
                                      disabled={isDeleting}
                                      className="inline-flex min-h-[34px] items-center rounded-[var(--radius-sm)] bg-[var(--color-danger)] px-2 text-xs font-semibold text-white"
                                    >
                                      Confirmar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="inline-flex min-h-[34px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] px-2 text-xs font-semibold text-[var(--text-main)]"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(rec.id)}
                                    aria-label={`Eliminar integración ${meta.label}`}
                                    className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {rec.configuredSecretKeys.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {rec.configuredSecretKeys.map((key) => (
                                  <span
                                    key={key}
                                    className="inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-success-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--color-success)]"
                                  >
                                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                    {key}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-color)] pt-3">
                    <button
                      type="button"
                      onClick={() => openEditorForRecord(provider, primaryRecord)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3.5 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)]"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{primaryRecord ? 'Configurar / Editar' : 'Configurar Integración'}</span>
                    </button>

                    {branches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openEditorForRecord(provider, null)}
                        className="inline-flex min-h-[40px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                      >
                        + Por Sucursal
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Provider Editor Drawer/Panel */}
        {editingProvider && (
          <form
            onSubmit={handleSaveIntegration}
            className="mt-6 space-y-5 rounded-[var(--radius-md)] border-2 border-[var(--color-primary)]/45 bg-[var(--bg-main)] p-5"
            noValidate
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] pb-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  Configurando: {INTEGRATION_PROVIDER_META[editingProvider].label}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Los datos públicos se envían en <code>configPublicJson</code> y las llaves privadas se
                  cifran independientemente en <code>secrets</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                aria-label="Cerrar configuración de integración"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {editorError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{editorError}</span>
              </div>
            )}

            {/* Scope, Mode & Active */}
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Alcance (Tenant o Sucursal)
                </label>
                <select
                  value={editorBranchId}
                  onChange={(e) => setEditorBranchId(e.target.value)}
                  disabled={Boolean(editingRecordId)}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)] disabled:opacity-65"
                >
                  <option value="">Global (Toda la cadena)</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} ({branch.commune})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  Entorno / Modo
                </label>
                <select
                  value={editorMode}
                  onChange={(e) => setEditorMode(e.target.value === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX')}
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-main)]"
                >
                  <option value="SANDBOX">SANDBOX (Pruebas)</option>
                  <option value="PRODUCTION">PRODUCTION (En Vivo)</option>
                </select>
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--text-main)]">
                  <input
                    type="checkbox"
                    checked={editorActive}
                    onChange={(e) => setEditorActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-primary)]"
                  />
                  <span>Integración Activa</span>
                </label>
              </div>
            </div>

            {/* Public Config Section */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4">
              <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Configuración Pública (configPublicJson)
              </h4>
              <div className="grid gap-4 md:grid-cols-2">
                {PROVIDER_PUBLIC_FIELDS[editingProvider].map((spec) => {
                  const isEmisor = spec.nestedIn === 'emisor';
                  const value = isEmisor ? (emisorValues[spec.key] ?? '') : (publicValues[spec.key] ?? '');

                  if (spec.type === 'boolean') {
                    return (
                      <div key={spec.key} className="flex items-end pb-1">
                        <label className="inline-flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)]">
                          <input
                            type="checkbox"
                            checked={Boolean(publicBooleans[spec.key])}
                            onChange={(e) =>
                              setPublicBooleans((prev) => ({
                                ...prev,
                                [spec.key]: e.target.checked
                              }))
                            }
                            className="h-4 w-4 accent-[var(--color-primary)]"
                          />
                          <span>{spec.label}</span>
                        </label>
                      </div>
                    );
                  }

                  if (spec.type === 'select') {
                    return (
                      <div key={spec.key}>
                        <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                          {spec.label}
                        </label>
                        <select
                          value={value}
                          onChange={(e) =>
                            setPublicValues((prev) => ({ ...prev, [spec.key]: e.target.value }))
                          }
                          className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                        >
                          {(spec.options ?? []).map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }

                  return (
                    <div key={spec.key}>
                      <label className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                        {spec.label}
                      </label>
                      <input
                        type={spec.type}
                        value={value}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          if (isEmisor) {
                            setEmisorValues((prev) => ({ ...prev, [spec.key]: nextVal }));
                          } else {
                            setPublicValues((prev) => ({ ...prev, [spec.key]: nextVal }));
                          }
                        }}
                        placeholder={spec.placeholder}
                        className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)]"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Secrets Vault Section */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--color-primary-text)]" aria-hidden="true" />
                  <span>Credenciales Cifradas (secrets — solo escritura)</span>
                </h4>
                <span className="text-xs text-[var(--text-muted)]">
                  Deja un campo vacío para conservar el secreto existente.
                </span>
              </div>

              <div className="space-y-4">
                {PROVIDER_SECRET_FIELDS[editingProvider].map((secret) => {
                  const isConfigured = configuredKeys.includes(secret.key);
                  const markedForClear = Boolean(clearSecrets[secret.key]);
                  const visible = Boolean(showSecrets[secret.key]);

                  return (
                    <div
                      key={secret.key}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--text-main)]">
                            {secret.label}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            ({secret.key})
                          </span>
                          {isConfigured && (
                            <span className="inline-flex items-center gap-1 rounded-[var(--radius-full)] bg-[var(--color-success-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-success)]">
                              Configurado en bóveda
                            </span>
                          )}
                        </div>

                        {isConfigured && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--color-danger)]">
                            <input
                              type="checkbox"
                              checked={markedForClear}
                              onChange={(e) =>
                                setClearSecrets((prev) => ({
                                  ...prev,
                                  [secret.key]: e.target.checked
                                }))
                              }
                              className="h-3.5 w-3.5 accent-[var(--color-danger)]"
                            />
                            <span>Eliminar secreto al guardar</span>
                          </label>
                        )}
                      </div>

                      {secret.multiline ? (
                        <textarea
                          rows={3}
                          disabled={markedForClear}
                          value={secretValues[secret.key] ?? ''}
                          onChange={(e) =>
                            setSecretValues((prev) => ({ ...prev, [secret.key]: e.target.value }))
                          }
                          placeholder={
                            markedForClear
                              ? 'Este secreto será eliminado de la bóveda al guardar.'
                              : isConfigured
                                ? 'Pegar nuevo contenido solo si deseas reemplazar el actual...'
                                : 'Pegar contenido cifrado / XML / Base64...'
                          }
                          className="w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs text-[var(--text-main)] disabled:opacity-50"
                        />
                      ) : (
                        <div className="relative">
                          <input
                            type={visible ? 'text' : 'password'}
                            disabled={markedForClear}
                            value={secretValues[secret.key] ?? ''}
                            onChange={(e) =>
                              setSecretValues((prev) => ({
                                ...prev,
                                [secret.key]: e.target.value
                              }))
                            }
                            autoComplete="new-password"
                            placeholder={
                              markedForClear
                                ? 'Se eliminará al guardar'
                                : isConfigured
                                  ? '•••••••• (dejar vacío para conservar)'
                                  : 'Ingresar llave secreta...'
                            }
                            className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] py-2 pl-3 pr-12 font-mono text-sm text-[var(--text-main)] disabled:opacity-50"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecrets((prev) => ({
                                ...prev,
                                [secret.key]: !prev[secret.key]
                              }))
                            }
                            aria-label={visible ? `Ocultar ${secret.label}` : `Mostrar ${secret.label}`}
                            className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                          >
                            {visible ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-3">
              <button
                type="button"
                onClick={closeEditor}
                disabled={isSaving}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-xs font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Guardar en Bóveda</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Webhook Events Log */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <Webhook className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[var(--text-main)]">
                Registro de Eventos Webhook (Mercado Pago / Transbank)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Auditoría de notificaciones recibidas, firmas verificadas y errores de procesamiento.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadWebhookEvents()}
            disabled={webhooksLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${webhooksLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        </div>

        {/* Filters */}
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">Proveedor</label>
            <select
              value={webhookProviderFilter}
              onChange={(e) => setWebhookProviderFilter(e.target.value as WebhookProvider | '')}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todos los proveedores</option>
              <option value="MERCADOPAGO">Mercado Pago</option>
              <option value="TRANSBANK">Transbank</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">Estado</label>
            <select
              value={webhookStatusFilter}
              onChange={(e) => setWebhookStatusFilter(e.target.value as WebhookEventStatus | '')}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="">Todos los estados</option>
              <option value="RECEIVED">RECEIVED</option>
              <option value="PROCESSED">PROCESSED</option>
              <option value="FAILED">FAILED</option>
              <option value="IGNORED">IGNORED</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-main)]">Límite</label>
            <select
              value={String(webhookLimit)}
              onChange={(e) => setWebhookLimit(Number.parseInt(e.target.value, 10) || 25)}
              className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
            >
              <option value="25">25 eventos</option>
              <option value="50">50 eventos</option>
              <option value="100">100 eventos</option>
            </select>
          </div>
        </div>

        {webhooksError && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{webhooksError}</span>
          </div>
        )}

        {webhooksLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span>Cargando eventos webhook...</span>
          </div>
        ) : webhookEvents.length === 0 ? (
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-main)] p-6 text-center text-sm text-[var(--text-muted)]">
            No se encontraron eventos webhook con los filtros seleccionados.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-color)]">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead className="bg-[var(--bg-elevated)] text-[var(--text-main)]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Fecha</th>
                  <th className="px-3 py-2.5 font-semibold">Proveedor</th>
                  <th className="px-3 py-2.5 font-semibold">Evento</th>
                  <th className="px-3 py-2.5 font-semibold">ID Externo</th>
                  <th className="px-3 py-2.5 font-semibold">Estado</th>
                  <th className="px-3 py-2.5 font-semibold">Hash</th>
                  <th className="px-3 py-2.5 font-semibold">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                {webhookEvents.map((ev) => {
                  const isExpanded = expandedWebhookId === ev.id;
                  return (
                    <tr key={ev.id} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-main)]">
                        {formatSantiagoDateTime(ev.createdAt) || ev.createdAt}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[var(--text-main)]">{ev.provider}</td>
                      <td className="px-3 py-2.5 font-mono text-[var(--text-main)]">{ev.eventType}</td>
                      <td className="px-3 py-2.5 font-mono text-[var(--text-muted)]">{ev.externalEventId}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-[var(--radius-full)] px-2 py-0.5 font-semibold ${isWebhookStatusBadgeClass(
                            ev.status
                          )}`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[var(--text-muted)]">
                        {ev.payloadHash.slice(0, 12)}
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedWebhookId(isExpanded ? null : ev.id)}
                          className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2 py-1 text-[11px] font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)]"
                        >
                          <FileCode2 className="h-3 w-3" aria-hidden="true" />
                          <span>{isExpanded ? 'Ocultar' : 'Ver'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          )}
                        </button>
                        {isExpanded && (
                          <div className="mt-2 space-y-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-2.5 font-mono text-[11px] text-[var(--text-main)]">
                            <p>
                              <span className="text-[var(--text-muted)]">ID interno:</span> {ev.id}
                            </p>
                            <p className="break-all">
                              <span className="text-[var(--text-muted)]">Payload SHA-256:</span>{' '}
                              {ev.payloadHash}
                            </p>
                            <p>
                              <span className="text-[var(--text-muted)]">Procesado:</span>{' '}
                              {ev.processedAt ? formatSantiagoDateTime(ev.processedAt) : 'Pendiente'}
                            </p>
                            {ev.errorMessage && (
                              <p className="text-[var(--color-danger)]">
                                <span className="font-semibold">Error:</span> {ev.errorMessage}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
