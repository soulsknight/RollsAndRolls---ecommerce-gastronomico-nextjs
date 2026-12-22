'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import { PASSWORD_POLICY_HINT, STRONG_PASSWORD_REGEX } from './admin-labels';

export interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Modo obligatorio (contraseña temporal): no se puede cerrar ni cancelar hasta cambiarla. */
  forced?: boolean;
}

export function ChangePasswordModal({ isOpen, onClose, forced = false }: ChangePasswordModalProps) {
  const router = useRouter();
  const { setUserState } = useAuth();
  const { t } = useI18n();
  const { showToast } = useToast();

  const titleId = useId();
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const currentInputRef = useRef<HTMLInputElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const resetForm = useCallback(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setErrorMessage(null);
  }, []);

  const handleClose = useCallback(() => {
    if (isSubmitting || forced) {
      return;
    }
    resetForm();
    onClose();
  }, [isSubmitting, forced, resetForm, onClose]);

  useEffect(() => {
    if (!isOpen) {
      resetForm();
      return;
    }

    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    setErrorMessage(null);

    const focusTimer = window.setTimeout(() => {
      currentInputRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      lastFocusedRef.current?.focus?.();
    };
  }, [isOpen, resetForm]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault();
        handleClose();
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
  }, [isOpen, isSubmitting, handleClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!currentPassword) {
      setErrorMessage('Ingresa tu contraseña actual.');
      return;
    }

    if (!STRONG_PASSWORD_REGEX.test(newPassword)) {
      setErrorMessage(PASSWORD_POLICY_HINT);
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage('La nueva contraseña debe ser diferente a la contraseña actual.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await adminApi.changeAdminPassword({
        currentPassword,
        newPassword
      });

      resetForm();
      onClose();
      showToast(res.message || 'Contraseña actualizada. Por seguridad, inicia sesión nuevamente.', 'success');

      if (res.sessionRevoked) {
        setUserState(null, false);
        router.replace('/admin/login');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'INVALID_CURRENT_PASSWORD') {
          setErrorMessage('La contraseña actual es incorrecta.');
        } else if (err.code === 'SAME_PASSWORD') {
          setErrorMessage('La nueva contraseña debe ser distinta a la actual.');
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

  const meetsPolicy = STRONG_PASSWORD_REGEX.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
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
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="text-base font-bold text-[var(--text-main)]">
                {t('adminNav.changePassword')}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {forced
                  ? 'Tu contraseña es temporal. Debes definir una nueva para continuar.'
                  : 'Al guardar, se cerrarán las sesiones activas por seguridad.'}
              </p>
            </div>
          </div>

          {!forced && (
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              aria-label={t('common.close')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5" noValidate>
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label htmlFor={currentId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
              Contraseña actual
            </label>
            <div className="relative">
              <input
                ref={currentInputRef}
                id={currentId}
                type={showCurrent ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
                disabled={isSubmitting}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                placeholder="Ingresa tu contraseña actual"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((prev) => !prev)}
                aria-label={showCurrent ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor={newId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
              {t('adminAuth.newPasswordLabel')}
            </label>
            <div className="relative">
              <input
                id={newId}
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={isSubmitting}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                placeholder="Mínimo 8 caracteres"
              />
              <button
                type="button"
                onClick={() => setShowNew((prev) => !prev)}
                aria-label={showNew ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showNew ? (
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
                  : meetsPolicy
                    ? 'text-[var(--color-success)]'
                    : 'text-[var(--color-warning)]'
              }`}
            >
              {meetsPolicy && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{PASSWORD_POLICY_HINT}</span>
            </p>
          </div>

          <div>
            <label htmlFor={confirmId} className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]">
              {t('adminAuth.confirmPasswordLabel')}
            </label>
            <div className="relative">
              <input
                id={confirmId}
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={isSubmitting}
                className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:border-[var(--color-primary)]"
                placeholder="Repite la nueva contraseña"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {confirmPassword.length > 0 && !passwordsMatch && (
              <p className="mt-1 text-xs text-[var(--color-danger)]">Las contraseñas no coinciden.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-4">
            {!forced && (
              <button
                type="button"
                onClick={handleClose}
                disabled={isSubmitting}
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{t('adminAuth.resetButton')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
