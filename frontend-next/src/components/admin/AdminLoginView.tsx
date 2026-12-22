'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBootstrap } from '@/components/providers/BootstrapProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { TurnstileWidget } from '@/components/shared/TurnstileWidget';
import { authApi } from '@/lib/api/auth';
import { ApiClientError } from '@/lib/api/client';
import { getDefaultAdminRoute, hasOperationalAccess } from '@/lib/rbac';
import type { CaptchaConfigResponse } from '@/types/api';
import { PASSWORD_POLICY_HINT, STRONG_PASSWORD_REGEX } from './admin-labels';

type AuthMode = 'login' | 'forgot' | 'reset';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AdminLoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const resetTokenParam = searchParams.get('resetToken')?.trim() || '';

  const { user, authenticated, isLoading: authLoading, hasOperationalRole, setUserState } =
    useAuth();
  const { tenant, branding, enabledModules } = useBootstrap();
  const { theme } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();

  const emailInputId = useId();
  const passwordInputId = useId();
  const forgotEmailInputId = useId();
  const newPasswordInputId = useId();
  const confirmPasswordInputId = useId();

  const [mode, setMode] = useState<AuthMode>(() => (resetTokenParam ? 'reset' : 'login'));
  const [logoSrc, setLogoSrc] = useState<string>(branding.logoUrl || '/assets/logo.png');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [captchaConfig, setCaptchaConfig] = useState<CaptchaConfigResponse>({
    enabled: false,
    siteKey: ''
  });
  const [captchaLoaded, setCaptchaLoaded] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setLogoSrc(branding.logoUrl || '/assets/logo.png');
  }, [branding.logoUrl]);

  useEffect(() => {
    if (resetTokenParam) {
      setMode('reset');
      setErrorMessage(null);
    }
  }, [resetTokenParam]);

  useEffect(() => {
    if (!authLoading && authenticated && user && hasOperationalRole && hasOperationalAccess(user.role) && !resetTokenParam) {
      router.replace(getDefaultAdminRoute(user.role, enabledModules));
    }
  }, [authLoading, authenticated, user, hasOperationalRole, resetTokenParam, enabledModules, router]);

  useEffect(() => {
    let active = true;
    void authApi
      .getCaptchaConfig()
      .then((cfg) => {
        if (active) {
          setCaptchaConfig({
            enabled: Boolean(cfg.enabled && cfg.siteKey),
            siteKey: cfg.siteKey || ''
          });
        }
      })
      .catch(() => {
        // Keep safe default if captcha config fails to load
      })
      .finally(() => {
        if (active) {
          setCaptchaLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage(null);
    setForgotSuccessMsg(null);
    setTurnstileToken('');
    setTurnstileResetKey((prev) => prev + 1);
    if (nextMode !== 'reset' && resetTokenParam) {
      router.replace('/admin/login');
    }
  };

  const resetCaptcha = () => {
    setTurnstileToken('');
    setTurnstileResetKey((prev) => prev + 1);
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (lockoutSeconds > 0) {
      return;
    }

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      setErrorMessage('Ingresa tu correo corporativo y contraseña.');
      return;
    }

    if (captchaConfig.enabled && !turnstileToken) {
      setErrorMessage(t('adminAuth.turnstileRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.adminLogin({
        email: normalizedEmail,
        password,
        turnstileToken: turnstileToken || ''
      });

      setUserState(res.user, false);
      showToast(res.message || 'Acceso autorizado al panel administrativo.', 'success');
      router.replace(getDefaultAdminRoute(res.user.role, enabledModules));
    } catch (err) {
      resetCaptcha();
      if (err instanceof ApiClientError) {
        if (err.status === 423 || err.code === 'ACCOUNT_LOCKED') {
          const retrySecs = Math.max(1, err.retryAfterSeconds ?? 900);
          setLockoutSeconds(retrySecs);
          setErrorMessage(err.message || t('adminAuth.accountLockedHint'));
        } else if (err.code === 'CAPTCHA_FAILED' || err.code === 'CAPTCHA_REQUIRED') {
          setErrorMessage(err.message || t('adminAuth.turnstileRequired'));
          if (err.requiresCaptcha && !captchaConfig.enabled) {
            void authApi
              .getCaptchaConfig()
              .then((cfg) =>
                setCaptchaConfig({ enabled: Boolean(cfg.enabled && cfg.siteKey), siteKey: cfg.siteKey || '' })
              )
              .catch(() => undefined);
          }
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage(t('common.errorGeneric'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setForgotSuccessMsg(null);

    const normalizedEmail = forgotEmail.trim();
    if (!normalizedEmail) {
      setErrorMessage('Ingresa el correo corporativo asociado a tu cuenta.');
      return;
    }

    if (captchaConfig.enabled && !turnstileToken) {
      setErrorMessage(t('adminAuth.turnstileRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.forgotAdminPassword({
        email: normalizedEmail,
        turnstileToken: turnstileToken || ''
      });
      const successText = res.message || t('adminAuth.resetSuccessGeneric');
      setForgotSuccessMsg(successText);
      showToast(successText, 'success');
      resetCaptcha();
    } catch (err) {
      resetCaptcha();
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(t('common.errorGeneric'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!resetTokenParam) {
      setErrorMessage('El enlace de recuperación es inválido o está incompleto.');
      return;
    }

    if (!STRONG_PASSWORD_REGEX.test(newPassword)) {
      setErrorMessage(PASSWORD_POLICY_HINT);
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Las contraseñas no coinciden.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.resetAdminPassword({
        token: resetTokenParam,
        newPassword
      });

      if (res.sessionRevoked) {
        setUserState(null, false);
      }

      setNewPassword('');
      setConfirmPassword('');
      showToast(
        res.message || 'Contraseña restablecida correctamente. Ya puedes iniciar sesión.',
        'success'
      );
      setMode('login');
      router.replace('/admin/login');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(t('common.errorGeneric'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const isClientSessionActive = Boolean(
    !authLoading && authenticated && user && !hasOperationalRole
  );
  const meetsNewPasswordPolicy = STRONG_PASSWORD_REGEX.test(newPassword);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-main)] text-[var(--text-main)]">
      {/* Top bar */}
      <header className="border-b border-[var(--border-color)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur-xs sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3.5 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('adminNav.backToStore')}</span>
          </Link>

          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="h-9 w-9 shrink-0 rounded-full object-contain"
            />
            <span className="truncate text-sm font-extrabold tracking-tight sm:text-base">
              {tenant.name}
            </span>
          </Link>

          <ThemeToggle />
        </div>
      </header>

      {/* Main Auth Card */}
      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[450px] rounded-[var(--radius-xl)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)] sm:p-8">
          <div className="mb-6 text-center">
            <img
              src={logoSrc}
              alt={tenant.name}
              onError={() => setLogoSrc('/assets/logo.png')}
              className="mx-auto mb-4 h-[76px] w-[76px] rounded-full object-contain shadow-[var(--shadow-primary)]"
            />

            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-primary)]/25 bg-[var(--color-primary)]/10 px-3 py-1 text-xs font-bold text-[var(--color-primary-text)]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('adminAuth.portalBadge')}</span>
            </span>

            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--text-main)]">
              {mode === 'login'
                ? t('adminAuth.title')
                : mode === 'forgot'
                  ? t('adminAuth.forgotTitle')
                  : t('adminAuth.resetTitle')}
            </h1>

            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              {mode === 'login'
                ? t('adminAuth.subtitle')
                : mode === 'forgot'
                  ? t('adminAuth.forgotSubtitle')
                  : 'Define una contraseña segura para recuperar el acceso a tu cuenta.'}
            </p>
          </div>

          {isClientSessionActive && (
            <div className="mb-4 flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary-text)]" aria-hidden="true" />
              <span>
                Tienes una sesión de cliente activa ({user?.email}). Al iniciar sesión aquí, cambiarás a una sesión corporativa.
              </span>
            </div>
          )}

          {(errorMessage || (mode === 'login' && lockoutSeconds > 0)) && (
            <div
              role="alert"
              className="mb-4 space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-3 text-sm text-[var(--color-danger)]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {errorMessage || t('adminAuth.accountLockedHint')}
                  </p>
                  {mode === 'login' && lockoutSeconds > 0 && (
                    <div className="mt-1.5 space-y-1 text-xs">
                      {errorMessage && errorMessage !== t('adminAuth.accountLockedHint') && (
                        <p>{t('adminAuth.accountLockedHint')}</p>
                      )}
                      <p className="inline-flex items-center gap-1.5 font-mono font-bold">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tiempo restante: {formatCountdown(lockoutSeconds)}</span>
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
              <div>
                <label htmlFor={emailInputId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
                  {t('adminAuth.emailLabel')}
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={emailInputId}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    required
                    disabled={isSubmitting || lockoutSeconds > 0}
                    placeholder="usuario@empresa.cl"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-10 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={passwordInputId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('adminAuth.passwordLabel')}
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={passwordInputId}
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    disabled={isSubmitting || lockoutSeconds > 0}
                    placeholder="••••••••"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-10 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)] disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {captchaLoaded && captchaConfig.enabled && (
                <div className="flex flex-col items-center">
                  <TurnstileWidget
                    enabled={captchaConfig.enabled}
                    siteKey={captchaConfig.siteKey}
                    theme={theme}
                    resetKey={turnstileResetKey}
                    onTokenChange={setTurnstileToken}
                    onError={() =>
                      setErrorMessage(
                        'No se pudo cargar la verificación de seguridad Turnstile. Intenta recargar.'
                      )
                    }
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  lockoutSeconds > 0 ||
                  (captchaConfig.enabled && !turnstileToken)
                }
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>
                  {isSubmitting ? t('adminAuth.verifying') : t('adminAuth.submitButton')}
                </span>
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email);
                    switchMode('forgot');
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center px-3 text-xs font-semibold text-[var(--color-primary-text)] underline-offset-4 hover:underline"
                >
                  {t('adminAuth.forgotPasswordLink')}
                </button>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4" noValidate>
              {forgotSuccessMsg && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-success)]/35 bg-[var(--color-success-bg)] px-3.5 py-3 text-sm text-[var(--color-success)]"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{forgotSuccessMsg}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor={forgotEmailInputId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('adminAuth.emailLabel')}
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={forgotEmailInputId}
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    autoComplete="email"
                    required
                    disabled={isSubmitting}
                    placeholder="usuario@empresa.cl"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-10 pr-3 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                  />
                </div>
              </div>

              {captchaLoaded && captchaConfig.enabled && (
                <div className="flex flex-col items-center">
                  <TurnstileWidget
                    enabled={captchaConfig.enabled}
                    siteKey={captchaConfig.siteKey}
                    theme={theme}
                    resetKey={turnstileResetKey}
                    onTokenChange={setTurnstileToken}
                    onError={() =>
                      setErrorMessage(
                        'No se pudo cargar la verificación de seguridad Turnstile. Intenta recargar.'
                      )
                    }
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting || (captchaConfig.enabled && !turnstileToken)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{t('adminAuth.sendResetLink')}</span>
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('adminAuth.backToLogin')}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor={newPasswordInputId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('adminAuth.newPasswordLabel')}
                </label>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={newPasswordInputId}
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={isSubmitting}
                    placeholder="Mínimo 8 caracteres"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-10 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                    className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p
                  className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                    newPassword.length === 0
                      ? 'text-[var(--text-muted)]'
                      : meetsNewPasswordPolicy
                        ? 'text-[var(--color-success)]'
                        : 'text-[var(--color-warning)]'
                  }`}
                >
                  {meetsNewPasswordPolicy && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{PASSWORD_POLICY_HINT}</span>
                </p>
              </div>

              <div>
                <label
                  htmlFor={confirmPasswordInputId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  {t('adminAuth.confirmPasswordLabel')}
                </label>
                <div className="relative">
                  <KeyRound
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={confirmPasswordInputId}
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={isSubmitting}
                    placeholder="Repite la nueva contraseña"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-10 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                    className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--color-primary)] px-5 text-sm font-bold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{t('adminAuth.resetButton')}</span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('adminAuth.backToLogin')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="inline-flex min-h-[44px] items-center justify-center px-2 text-xs font-semibold text-[var(--color-primary-text)] hover:underline"
                >
                  Solicitar nuevo enlace
                </button>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-4 text-center text-xs text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row">
          <span>
            {tenant.name} · {t('adminNav.brandLabel')}
          </span>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center font-semibold text-[var(--color-primary-text)] hover:underline sm:min-h-0"
          >
            Volver a la Carta Pública
          </Link>
        </div>
      </footer>
    </div>
  );
}
