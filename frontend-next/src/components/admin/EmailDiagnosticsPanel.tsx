'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck
} from 'lucide-react';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import type { EmailDiagnosticsDto } from '@/types/api';
import { formatSantiagoDateTime } from './admin-labels';

function readStringField(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  return typeof val === 'string' ? val : '';
}

function readBooleanField(obj: Record<string, unknown>, key: string): boolean {
  return obj[key] === true;
}

function readNumberField(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function normalizeDkimRecords(rawRecords: unknown[]): Array<{ selector: string; value: string }> {
  const normalized: Array<{ selector: string; value: string }> = [];
  for (const rec of rawRecords) {
    if (typeof rec === 'string') {
      normalized.push({ selector: 'dkim', value: rec });
    } else if (rec && typeof rec === 'object') {
      const obj = rec as Record<string, unknown>;
      const selector = typeof obj.selector === 'string' ? obj.selector : 'dkim';
      const value = typeof obj.value === 'string' ? obj.value : JSON.stringify(obj);
      normalized.push({ selector, value });
    }
  }
  return normalized;
}

export function EmailDiagnosticsPanel() {
  const { showToast } = useToast();

  const [diagnostics, setDiagnostics] = useState<EmailDiagnosticsDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{
    message: string;
    emailSent: boolean;
    emailSimulated: boolean;
    emailError: string | null;
  } | null>(null);
  const [copiedHostKey, setCopiedHostKey] = useState<string | null>(null);

  const fetchDiagnostics = useCallback(
    async (showFeedback = false) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await adminApi.getEmailDiagnostics();
        setDiagnostics(res);
        if (showFeedback) {
          showToast('Diagnóstico DNS actualizado.', 'success');
        }
      } catch (err) {
        const msg =
          err instanceof ApiClientError ? err.message : 'No se pudo cargar el diagnóstico de correo y DNS.';
        setLoadError(msg);
        if (showFeedback) {
          showToast(msg, 'error');
        }
      } finally {
        setIsLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void fetchDiagnostics(false);
  }, [fetchDiagnostics]);

  const handleSendTestEmail = async () => {
    setIsSendingTest(true);
    setTestResult(null);
    try {
      const res = await adminApi.sendTestEmail();
      setTestResult({
        message: res.message,
        emailSent: res.emailSent,
        emailSimulated: res.emailSimulated,
        emailError: res.emailError
      });
      showToast(res.message || 'Prueba de correo ejecutada.', res.emailSent ? 'success' : 'info');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'No se pudo enviar el correo de prueba.';
      showToast(msg, 'error');
      setTestResult({
        message: msg,
        emailSent: false,
        emailSimulated: false,
        emailError: msg
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHostKey(key);
      showToast('Valor copiado al portapapeles.', 'success');
      window.setTimeout(() => {
        setCopiedHostKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      showToast('No se pudo copiar automáticamente.', 'warning');
    }
  };

  const providerObj = (diagnostics?.provider ?? {}) as Record<string, unknown>;
  const activeProvider =
    readStringField(providerObj, 'activeProvider') || readStringField(providerObj, 'mode') || 'unconfigured';
  const effectiveFrom =
    readStringField(providerObj, 'effectiveFrom') ||
    readStringField(providerObj, 'emailFrom') ||
    'No configurado';
  const replyTo = readStringField(providerObj, 'replyTo');
  const smtpHost = readStringField(providerObj, 'smtpHost');
  const smtpPort = readNumberField(providerObj, 'smtpPort');
  const webhookConfigured =
    readBooleanField(providerObj, 'webhookConfigured') || diagnostics?.checks.webhookSecret.status === 'ok';
  const turnstileConfigured =
    readBooleanField(providerObj, 'turnstileConfigured') || diagnostics?.checks.turnstile.status === 'ok';

  const providerLabel =
    activeProvider === 'resend'
      ? 'Resend API'
      : activeProvider === 'smtp'
        ? `SMTP (${smtpHost || 'Personalizado'}${smtpPort ? `:${smtpPort}` : ''})`
        : 'Sin configurar (Simulado)';

  const dkimRecords = diagnostics ? normalizeDkimRecords(diagnostics.checks.dkim.records as unknown[]) : [];

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-color)] pb-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-[var(--text-main)]">
              Seguridad y Entregabilidad de Correos (SPF / DKIM / DMARC)
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Audita en vivo el proveedor transaccional del tenant, firma de webhooks y registros DNS.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchDiagnostics(true)}
            disabled={isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-4 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Actualizar Diagnóstico DNS</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSendTestEmail()}
            disabled={isSendingTest || isLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-xs font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSendingTest ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Enviar Correo de Prueba a mi Cuenta</span>
          </button>
        </div>
      </div>

      {testResult && (
        <div
          role={testResult.emailError ? 'alert' : 'status'}
          className={`mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border px-4 py-3 text-sm ${
            testResult.emailSent
              ? 'border-[var(--color-success)]/40 bg-[var(--color-success-bg)] text-[var(--color-success)]'
              : testResult.emailSimulated
                ? 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                : 'border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
          }`}
        >
          {testResult.emailSent ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div>
            <p className="font-semibold">{testResult.message}</p>
            {testResult.emailError && <p className="mt-0.5 text-xs">{testResult.emailError}</p>}
          </div>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {isLoading && !diagnostics ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>Analizando registros DNS y proveedor de correo...</span>
        </div>
      ) : diagnostics ? (
        <div className="space-y-5">
          {/* 3 Summary Cards */}
          <div className="grid gap-4 md:grid-cols-3">
            {/* Card 1: Active Provider */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Proveedor Activo
              </p>
              <p className="mt-1.5 text-base font-bold text-[var(--text-main)]">{providerLabel}</p>
              <p className="mt-1 break-all text-xs text-[var(--text-muted)]">
                Remitente: <span className="font-medium text-[var(--text-main)]">{effectiveFrom}</span>
              </p>
              {replyTo && (
                <p className="mt-0.5 break-all text-xs text-[var(--text-muted)]">
                  Reply-To: <span className="font-medium text-[var(--text-main)]">{replyTo}</span>
                </p>
              )}
            </div>

            {/* Card 2: DNS Records */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Registros DNS ({diagnostics.domain})
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 text-xs font-semibold ${
                    diagnostics.checks.spf.status === 'ok'
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                  }`}
                >
                  {diagnostics.checks.spf.status === 'ok' ? 'SPF OK' : 'SPF Pendiente'}
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 text-xs font-semibold ${
                    diagnostics.checks.dkim.status === 'ok'
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                  }`}
                >
                  {diagnostics.checks.dkim.status === 'ok' ? 'DKIM OK' : 'DKIM Pendiente'}
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 text-xs font-semibold ${
                    diagnostics.checks.dmarc.status === 'ok'
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : diagnostics.checks.dmarc.status === 'warning'
                        ? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                        : 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                  }`}
                >
                  {diagnostics.checks.dmarc.status === 'ok'
                    ? `DMARC (${diagnostics.checks.dmarc.policy || 'OK'})`
                    : diagnostics.checks.dmarc.status === 'warning'
                      ? `DMARC (${diagnostics.checks.dmarc.policy || 'Monitoreo'})`
                      : 'DMARC Pendiente'}
                </span>
              </div>

              {dkimRecords.length > 0 && (
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  Selectores DKIM activos:{' '}
                  <span className="font-mono text-[var(--text-main)]">
                    {dkimRecords.map((r) => r.selector).join(', ')}
                  </span>
                </p>
              )}
            </div>

            {/* Card 3: Endpoint Protections */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Protecciones de Endpoints
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 text-xs font-semibold ${
                    webhookConfigured
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {webhookConfigured ? 'Webhook HMAC OK' : 'Webhook sin secreto'}
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-full)] px-2.5 py-1 text-xs font-semibold ${
                    turnstileConfigured
                      ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                      : 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                  }`}
                >
                  {turnstileConfigured ? 'Turnstile OK' : 'Turnstile sin llaves'}
                </span>
              </div>
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                Última verificación: {formatSantiagoDateTime(diagnostics.checkedAt) || diagnostics.checkedAt}
              </p>
            </div>
          </div>

          {/* Warnings / Success Banner */}
          {diagnostics.warnings.length > 0 ? (
            <div
              role="status"
              className="rounded-[var(--radius-md)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] p-4 text-sm text-[var(--color-warning)]"
            >
              <p className="mb-1.5 flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Acciones recomendadas para entregabilidad real en Gmail / Outlook:</span>
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {diagnostics.warnings.map((warning, idx) => (
                  <li key={`${idx}-${warning.slice(0, 20)}`}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-success)]/40 bg-[var(--color-success-bg)] px-4 py-3 text-sm font-medium text-[var(--color-success)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Proveedor, firma webhook y registros DNS configurados correctamente.</span>
            </div>
          )}

          {/* Recommended DNS Records Table */}
          <div>
            <h3 className="mb-2.5 text-sm font-bold text-[var(--text-main)]">Registros DNS Recomendados</h3>
            <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-color)]">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-main)]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Protocolo</th>
                    <th className="px-3.5 py-2.5 font-semibold">Tipo</th>
                    <th className="px-3.5 py-2.5 font-semibold">Host / Nombre</th>
                    <th className="px-3.5 py-2.5 font-semibold">Valor Recomendado</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Copiar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] bg-[var(--bg-surface)]">
                  {diagnostics.recommendedRecords.map((rec) => {
                    const rowKey = `${rec.purpose}-${rec.host}`;
                    const isCopied = copiedHostKey === rowKey;
                    return (
                      <tr key={rowKey} className="align-top">
                        <td className="px-3.5 py-3 font-medium text-[var(--text-main)]">{rec.purpose}</td>
                        <td className="px-3.5 py-3">
                          <span className="inline-flex rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono font-semibold text-[var(--text-main)]">
                            {rec.type}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 font-mono text-[var(--text-main)]">{rec.host}</td>
                        <td className="px-3.5 py-3">
                          <p className="break-all font-mono text-[var(--text-main)]">{rec.value}</p>
                          {rec.notes && <p className="mt-1 text-[var(--text-muted)]">{rec.notes}</p>}
                        </td>
                        <td className="px-3.5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleCopy(rowKey, rec.value)}
                            aria-label={`Copiar valor DNS de ${rec.purpose}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-2.5 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                          >
                            {isCopied ? (
                              <Check className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isCopied ? 'Copiado' : 'Copiar'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
