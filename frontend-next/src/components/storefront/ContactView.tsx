'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  Headphones,
  Loader2,
  Send,
  Smartphone,
  Store,
  Utensils,
  type LucideIcon
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { TurnstileWidget } from '@/components/shared/TurnstileWidget';
import type { TranslationKey } from '@/i18n';
import { authApi } from '@/lib/api/auth';
import { ApiClientError } from '@/lib/api/client';
import { storeApi } from '@/lib/api/store';
import { supportApi } from '@/lib/api/support';
import {
  extractChileanLocalPhone,
  formatChileanFullPhone,
  isValidChileanLocalPhone
} from '@/lib/chilean-validators';
import type { BranchDto, CaptchaConfigResponse } from '@/types/api';

const REASON_OPTIONS: ReadonlyArray<{ value: string; labelKey: TranslationKey }> = [
  { value: 'Consulta', labelKey: 'contact.reasonInquiry' },
  { value: 'Eliminación de la cuenta', labelKey: 'contact.reasonDeleteAccount' },
  { value: 'Error en mi cobro', labelKey: 'contact.reasonBillingError' },
  { value: 'Felicitaciones', labelKey: 'contact.reasonCompliment' },
  { value: 'Me faltó un producto', labelKey: 'contact.reasonMissingItem' },
  { value: 'Mi pedido se demoró', labelKey: 'contact.reasonDelayedOrder' },
  { value: 'Modificación de la cuenta', labelKey: 'contact.reasonModifyAccount' },
  { value: 'Problemas de calidad del producto', labelKey: 'contact.reasonQualityIssue' },
  { value: 'Tuve otro problema', labelKey: 'contact.reasonOther' }
];

const ORIGIN_OPTIONS: ReadonlyArray<{ value: string; labelKey: TranslationKey; Icon: LucideIcon }> = [
  { value: 'Despacho', labelKey: 'contact.originDelivery', Icon: Bike },
  { value: 'Retiro', labelKey: 'contact.originPickup', Icon: Store },
  { value: 'Consumo local', labelKey: 'contact.originDineIn', Icon: Utensils },
  { value: 'Plataforma de terceros', labelKey: 'contact.originThirdParty', Icon: Smartphone }
];

export function ContactView() {
  const { user } = useAuth();
  const { branches: bootstrapBranches } = useBootstrap();
  const { t } = useI18n();
  const { theme } = useTheme();
  const { showToast } = useToast();

  const reasonId = useId();
  const branchIdField = useId();
  const firstNameId = useId();
  const lastNameId = useId();
  const phoneId = useId();
  const emailId = useId();
  const originLegendId = useId();
  const messageId = useId();

  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const [branches, setBranches] = useState<BranchDto[]>(bootstrapBranches);
  const [captchaConfig, setCaptchaConfig] = useState<CaptchaConfigResponse>({
    enabled: false,
    siteKey: ''
  });
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [reason, setReason] = useState('');
  const [branchId, setBranchId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [orderOrigin, setOrderOrigin] = useState('Despacho');
  const [message, setMessage] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    void storeApi
      .getBranches()
      .then((res) => {
        if (active && Array.isArray(res.branches) && res.branches.length > 0) {
          setBranches(res.branches);
        }
      })
      .catch(() => {
        // Fallback to bootstrapBranches already seeded in state
      });

    void authApi
      .getCaptchaConfig()
      .then((cfg) => {
        if (active) {
          setCaptchaConfig(cfg);
        }
      })
      .catch(() => {
        // Fail open when captcha config endpoint is unreachable in dev
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }
    setFirstName((prev) => prev || user.firstName || '');
    setLastName((prev) => prev || user.lastName || '');
    setPhone((prev) => prev || extractChileanLocalPhone(user.phone || ''));
    setEmail((prev) => prev || user.email || '');
  }, [user]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setSubmitSuccess(null);

    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (!reason || !trimmedFirstName || !trimmedEmail || !trimmedMessage) {
      const msg = t('checkout.contactRequiredError');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    if (branches.length > 0 && !branchId) {
      const msg = t('contact.branchPlaceholder');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!isValidChileanLocalPhone(phone)) {
      const msg = t('common.phoneInvalid');
      setFormError(msg);
      showToast(msg, 'error');
      phoneInputRef.current?.focus();
      return;
    }

    if (captchaConfig.enabled && captchaConfig.siteKey && !turnstileToken) {
      const msg = t('contact.captchaRequired');
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await supportApi.createSupportTicket({
        reason,
        branchId: branchId || null,
        firstName: trimmedFirstName,
        lastName: trimmedLastName,
        phone: formatChileanFullPhone(phone),
        email: trimmedEmail,
        orderOrigin,
        message: trimmedMessage,
        turnstileToken: turnstileToken || undefined
      });

      const successMsg = res.message || t('contact.ticketSuccess');
      setSubmitSuccess(successMsg);
      setMessage('');
      setTurnstileResetKey((prev) => prev + 1);
      showToast(successMsg, 'success');
    } catch (err) {
      const errMsg = err instanceof ApiClientError ? err.message : t('common.errorGeneric');
      setFormError(errMsg);
      setTurnstileResetKey((prev) => prev + 1);
      showToast(errMsg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[780px] flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <div className="rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-md)] sm:p-8">
        <header className="mb-6 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-semibold text-[var(--color-primary-text)]">
            <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('nav.contactUs')}</span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-main)] sm:text-3xl">
            {t('contact.title')}
          </h1>
          <p className="text-sm text-[var(--text-muted)] sm:text-base">{t('contact.subtitle')}</p>
        </header>

        {submitSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-success)]/30 bg-[var(--color-success-bg)] p-4 text-sm font-medium text-[var(--color-success)]"
          >
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{submitSuccess}</span>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] p-4 text-sm font-medium text-[var(--color-danger)]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={reasonId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('contact.reasonLabel')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <select
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="">{t('contact.reasonPlaceholder')}</option>
                {REASON_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={branchIdField}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('contact.branchLabel')}{' '}
                {branches.length > 0 && <span className="text-[var(--color-primary-text)]">*</span>}
              </label>
              <select
                id={branchIdField}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required={branches.length > 0}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="">{t('contact.branchPlaceholder')}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.commune})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={firstNameId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('profile.firstName')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <input
                id={firstNameId}
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                maxLength={80}
                required
                autoComplete="given-name"
                placeholder={t('contact.firstNamePlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={lastNameId}
                className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]"
              >
                {t('profile.lastName')}{' '}
                <span className="text-xs font-normal text-[var(--text-muted)]">({t('common.optional')})</span>
              </label>
              <input
                id={lastNameId}
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                maxLength={80}
                autoComplete="family-name"
                placeholder={t('contact.lastNamePlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={phoneId} className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]">
                {t('profile.phone')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <div className="flex min-h-[44px] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] focus-within:border-[var(--color-primary)]">
                <span className="inline-flex items-center border-r border-[var(--border-color)] bg-[var(--bg-elevated)] px-3 text-sm font-bold text-[var(--text-muted)]">
                  +56
                </span>
                <input
                  ref={phoneInputRef}
                  id={phoneId}
                  type="tel"
                  inputMode="numeric"
                  maxLength={9}
                  required
                  autoComplete="tel-national"
                  value={phone}
                  onChange={(e) => setPhone(extractChileanLocalPhone(e.target.value))}
                  placeholder={t('contact.phonePlaceholder')}
                  className="min-h-[44px] w-full bg-transparent px-3 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor={emailId} className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]">
                {t('profile.email')} <span className="text-[var(--color-primary-text)]">*</span>
              </label>
              <input
                id={emailId}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={254}
                required
                autoComplete="email"
                placeholder={t('contact.emailPlaceholder')}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span id={originLegendId} className="mb-2 block text-sm font-semibold text-[var(--text-main)]">
              {t('contact.originLabel')}
            </span>
            <div
              role="radiogroup"
              aria-labelledby={originLegendId}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
            >
              {ORIGIN_OPTIONS.map(({ value, labelKey, Icon }) => {
                const isSelected = orderOrigin === value;
                return (
                  <label
                    key={value}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border px-3.5 py-2.5 text-sm font-semibold transition focus-within:ring-2 focus-within:ring-[var(--color-primary)] ${
                      isSelected
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary-text)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-main)] text-[var(--text-main)] hover:border-[var(--color-primary)]/50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="orderOrigin"
                      value={value}
                      checked={isSelected}
                      onChange={() => setOrderOrigin(value)}
                      className="sr-only"
                    />
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t(labelKey)}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor={messageId} className="mb-1.5 block text-sm font-semibold text-[var(--text-main)]">
              {t('contact.messageLabel')} <span className="text-[var(--color-primary-text)]">*</span>
            </label>
            <textarea
              id={messageId}
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={2000}
              required
              placeholder={t('contact.messagePlaceholder')}
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <TurnstileWidget
            enabled={captchaConfig.enabled}
            siteKey={captchaConfig.siteKey}
            theme={theme}
            resetKey={turnstileResetKey}
            onTokenChange={setTurnstileToken}
          />

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-6 py-3 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{t('contact.submitting')}</span>
              </>
            ) : (
              <>
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{t('contact.submitTicket')}</span>
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}
