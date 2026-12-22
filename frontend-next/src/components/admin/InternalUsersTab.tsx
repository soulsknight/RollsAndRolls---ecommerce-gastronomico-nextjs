'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  X
} from 'lucide-react';
import { useToast } from '@/components/providers/ToastProvider';
import { adminApi } from '@/lib/api/admin';
import { ApiClientError } from '@/lib/api/client';
import { isBranchScoped, isTenantAdmin } from '@/lib/rbac';
import type { AdminRole, AuthUserDto } from '@/types/api';
import { useAdminShell } from './AdminContext';
import {
  PASSWORD_POLICY_HINT,
  ROLE_LABELS,
  STRONG_PASSWORD_REGEX
} from './admin-labels';

const ASSIGNABLE_ROLES: AdminRole[] = [
  'BRANCH_ADMIN',
  'STAFF',
  'KDS_OPERATOR',
  'TENANT_ADMIN'
];

export function InternalUsersTab() {
  const { user: currentUser, isTenantAdminUser, branches } = useAdminShell();
  const { showToast } = useToast();

  const [users, setUsers] = useState<AuthUserDto[]>([]);
  const [loading, setLoading] = useState(isTenantAdminUser);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Create Modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createRole, setCreateRole] = useState<AdminRole>('BRANCH_ADMIN');
  const [createBranchId, setCreateBranchId] = useState('');
  const [createFirstName, setCreateFirstName] = useState('');
  const [createLastName, setCreateLastName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Reset Password Modal state
  const [resetTarget, setResetTarget] = useState<AuthUserDto | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const createDialogRef = useRef<HTMLDivElement | null>(null);
  const createRoleRef = useRef<HTMLSelectElement | null>(null);
  const createLastFocusRef = useRef<HTMLElement | null>(null);

  const resetDialogRef = useRef<HTMLDivElement | null>(null);
  const resetInputRef = useRef<HTMLInputElement | null>(null);
  const resetLastFocusRef = useRef<HTMLElement | null>(null);

  const createTitleId = useId();
  const createRoleId = useId();
  const createBranchFieldId = useId();
  const createFirstNameId = useId();
  const createLastNameId = useId();
  const createEmailId = useId();
  const createPasswordId = useId();

  const resetTitleId = useId();
  const resetInputId = useId();

  const loadUsers = useCallback(async () => {
    if (!isTenantAdminUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listInternalUsers();
      setUsers(Array.isArray(res.users) ? res.users : []);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'No pudimos cargar las cuentas internas.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [isTenantAdminUser]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const closeCreateModal = useCallback(() => {
    if (isCreating) {
      return;
    }
    setIsCreateOpen(false);
    setCreateError(null);
    setCreatePassword('');
    setShowCreatePassword(false);
  }, [isCreating]);

  const closeResetModal = useCallback(() => {
    if (isResetting) {
      return;
    }
    setResetTarget(null);
    setResetPassword('');
    setShowResetPassword(false);
    setResetError(null);
  }, [isResetting]);

  const isResetModalOpen = Boolean(resetTarget);

  useEffect(() => {
    if (!isCreateOpen) {
      return;
    }
    createLastFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      createRoleRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(timer);
      createLastFocusRef.current?.focus?.();
    };
  }, [isCreateOpen]);

  useEffect(() => {
    if (!isCreateOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isCreating) {
        event.preventDefault();
        closeCreateModal();
        return;
      }
      if (event.key === 'Tab' && createDialogRef.current) {
        const focusable = createDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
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
  }, [isCreateOpen, isCreating, closeCreateModal]);

  useEffect(() => {
    if (!isResetModalOpen) {
      return;
    }
    resetLastFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      resetInputRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(timer);
      resetLastFocusRef.current?.focus?.();
    };
  }, [isResetModalOpen]);

  useEffect(() => {
    if (!isResetModalOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isResetting) {
        event.preventDefault();
        closeResetModal();
        return;
      }
      if (event.key === 'Tab' && resetDialogRef.current) {
        const focusable = resetDialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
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
  }, [isResetModalOpen, isResetting, closeResetModal]);

  if (!isTenantAdminUser) {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-8 text-center shadow-[var(--shadow-sm)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-3 text-base font-bold text-[var(--text-main)]">
          Acceso exclusivo de Administración General
        </h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">
          Solo los usuarios con rol Administrador General o Plataforma pueden gestionar cuentas
          internas.
        </p>
      </div>
    );
  }

  const openCreateModal = () => {
    setCreateRole('BRANCH_ADMIN');
    setCreateBranchId(branches[0]?.id ?? '');
    setCreateFirstName('');
    setCreateLastName('');
    setCreateEmail('');
    setCreatePassword('');
    setShowCreatePassword(false);
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError(null);

    const trimmedFirst = createFirstName.trim();
    const trimmedLast = createLastName.trim();
    const trimmedEmail = createEmail.trim();
    const branchRequired = isBranchScoped(createRole);

    if (branchRequired && !createBranchId) {
      setCreateError('Debes asignar una sucursal para este rol operativo.');
      return;
    }
    if (!trimmedFirst) {
      setCreateError('El nombre es obligatorio.');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setCreateError('Ingresa un correo corporativo válido.');
      return;
    }
    if (!STRONG_PASSWORD_REGEX.test(createPassword)) {
      setCreateError(PASSWORD_POLICY_HINT);
      return;
    }

    setIsCreating(true);
    try {
      const res = await adminApi.createInternalUser({
        role: createRole,
        branchId: branchRequired ? createBranchId : null,
        firstName: trimmedFirst,
        lastName: trimmedLast || undefined,
        email: trimmedEmail,
        password: createPassword
      });

      showToast(res.message || 'Cuenta interna creada correctamente.', 'success');
      setIsCreateOpen(false);
      setCreatePassword('');
      setShowCreatePassword(false);
      await loadUsers();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'No pudimos crear la cuenta interna.';
      setCreateError(msg);
      showToast(msg, 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resetTarget) return;

    setResetError(null);
    if (!STRONG_PASSWORD_REGEX.test(resetPassword)) {
      setResetError(PASSWORD_POLICY_HINT);
      return;
    }

    setIsResetting(true);
    try {
      const res = await adminApi.resetInternalUserPassword(resetTarget.id, resetPassword);
      showToast(res.message || 'Contraseña restablecida y sesiones revocadas.', 'success');
      setResetTarget(null);
      setResetPassword('');
      setShowResetPassword(false);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'No pudimos restablecer la contraseña.';
      setResetError(msg);
      showToast(msg, 'error');
    } finally {
      setIsResetting(false);
    }
  };

  const handleToggleActive = async (target: AuthUserDto) => {
    const currentlyActive = target.isActive !== false;
    if (target.id === currentUser.id && currentlyActive) {
      showToast('No puedes suspender tu propia cuenta de administrador.', 'warning');
      return;
    }

    setTogglingId(target.id);
    try {
      const res = await adminApi.toggleInternalUserActive(target.id, !currentlyActive);
      showToast(
        res.message ||
          (!currentlyActive ? 'Cuenta reactivada correctamente.' : 'Cuenta suspendida correctamente.'),
        'success'
      );
      await loadUsers();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'No pudimos actualizar el estado de la cuenta.';
      showToast(msg, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const createMeetsPolicy = STRONG_PASSWORD_REGEX.test(createPassword);
  const resetMeetsPolicy = STRONG_PASSWORD_REGEX.test(resetPassword);
  const showBranchField = isBranchScoped(createRole);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[var(--text-main)]">
            Cuentas Corporativas y Operativas
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Aislamiento multi-sucursal por rol y contraseñas cifradas con bcrypt (12 rondas).
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] shadow-[var(--shadow-primary)] transition-colors hover:bg-[var(--color-primary-hover)]"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Crear Nueva Cuenta</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
        {loading && users.length === 0 ? (
          <div className="flex min-h-[220px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--color-primary-text)]"
                aria-hidden="true"
              />
              <span>Cargando cuentas corporativas...</span>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/60 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="px-4 py-3">Sucursal Asignada</th>
                  <th className="px-4 py-3">Correo de Acceso</th>
                  <th className="px-4 py-3">Encargado</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones de Seguridad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
                      No hay usuarios internos registrados.
                    </td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const isActive = u.isActive !== false;
                    const isGlobalRole = isTenantAdmin(u.role);
                    const isToggling = togglingId === u.id;
                    const selfSuspendBlocked = isSelf && isActive;

                    return (
                      <tr
                        key={u.id}
                        className="transition-colors hover:bg-[var(--bg-elevated)]/35"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[var(--text-main)]">
                            {u.branchCommune || 'Global'}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            {u.branchName || 'Todas las Sucursales (Global)'}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[var(--text-main)]">{u.email}</span>
                            {isSelf && (
                              <span className="rounded-full bg-[var(--color-primary)]/12 px-2 py-0.5 text-[11px] font-bold text-[var(--color-primary-text)]">
                                Tú
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium text-[var(--text-main)]">
                          {`${u.firstName || ''} ${u.lastName || ''}`.trim() || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                              isGlobalRole
                                ? 'bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-main)]'
                            }`}
                          >
                            {isGlobalRole && <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                            <span>{ROLE_LABELS[u.role] || u.role}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {isActive ? (
                            <span className="inline-flex rounded-full bg-[var(--color-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-success)]">
                              Activo
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-[var(--color-danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--color-danger)]">
                              Suspendido
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setResetPassword('');
                                setShowResetPassword(false);
                                setResetError(null);
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-xs font-semibold text-[var(--text-main)] transition-colors hover:bg-[var(--bg-elevated)]"
                            >
                              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Restablecer Contraseña</span>
                            </button>

                            <button
                              type="button"
                              disabled={selfSuspendBlocked || isToggling}
                              title={
                                selfSuspendBlocked
                                  ? 'No puedes suspender tu propia cuenta de administrador.'
                                  : isActive
                                    ? 'Suspender acceso de esta cuenta'
                                    : 'Reactivar acceso de esta cuenta'
                              }
                              onClick={() => void handleToggleActive(u)}
                              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                isActive
                                  ? 'border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)] hover:bg-[var(--color-danger)] hover:text-white'
                                  : 'border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)] hover:bg-[var(--color-success)] hover:text-white'
                              }`}
                            >
                              {isToggling ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : isActive ? (
                                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{isActive ? 'Suspender' : 'Activar'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Internal User Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeCreateModal();
            }
          }}
        >
          <div
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={createTitleId}
            className="w-full max-w-lg overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 id={createTitleId} className="text-base font-bold text-[var(--text-main)]">
                    Crear Cuenta Corporativa
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Asigna rol, sucursal y contraseña inicial segura.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCreateModal}
                disabled={isCreating}
                aria-label="Cerrar modal de creación"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 p-5" noValidate>
              {createError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={createRoleId}
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    Rol asignado *
                  </label>
                  <select
                    ref={createRoleRef}
                    id={createRoleId}
                    value={createRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as AdminRole;
                      setCreateRole(nextRole);
                      if (isBranchScoped(nextRole) && !createBranchId && branches[0]?.id) {
                        setCreateBranchId(branches[0].id);
                      }
                    }}
                    disabled={isCreating}
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  >
                    {ASSIGNABLE_ROLES.map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {ROLE_LABELS[roleKey]}
                      </option>
                    ))}
                  </select>
                </div>

                {showBranchField && (
                  <div>
                    <label
                      htmlFor={createBranchFieldId}
                      className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                    >
                      Sucursal asignada *
                    </label>
                    <select
                      id={createBranchFieldId}
                      value={createBranchId}
                      onChange={(e) => setCreateBranchId(e.target.value)}
                      disabled={isCreating}
                      required
                      className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                    >
                      <option value="">Selecciona una sucursal...</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.commune} ({b.name}){!b.isOpen ? ' · Pausada' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={createFirstNameId}
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    Nombre *
                  </label>
                  <input
                    id={createFirstNameId}
                    type="text"
                    maxLength={80}
                    required
                    value={createFirstName}
                    onChange={(e) => setCreateFirstName(e.target.value)}
                    disabled={isCreating}
                    placeholder="Ej: Camila"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor={createLastNameId}
                    className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                  >
                    Apellido
                  </label>
                  <input
                    id={createLastNameId}
                    type="text"
                    maxLength={80}
                    value={createLastName}
                    onChange={(e) => setCreateLastName(e.target.value)}
                    disabled={isCreating}
                    placeholder="Ej: Rojas"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={createEmailId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Correo corporativo *
                </label>
                <input
                  id={createEmailId}
                  type="email"
                  maxLength={254}
                  required
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  disabled={isCreating}
                  placeholder="encargado@rollsandrolls.cl"
                  className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]"
                />
              </div>

              <div>
                <label
                  htmlFor={createPasswordId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Contraseña inicial *
                </label>
                <div className="relative">
                  <input
                    id={createPasswordId}
                    type={showCreatePassword ? 'text' : 'password'}
                    minLength={8}
                    maxLength={100}
                    required
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    disabled={isCreating}
                    placeholder="Mínimo 8 caracteres"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((prev) => !prev)}
                    aria-label={
                      showCreatePassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                    }
                    className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    {showCreatePassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p
                  className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                    createPassword.length === 0
                      ? 'text-[var(--text-muted)]'
                      : createMeetsPolicy
                        ? 'text-[var(--color-success)]'
                        : 'text-[var(--color-warning)]'
                  }`}
                >
                  {createMeetsPolicy && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{PASSWORD_POLICY_HINT}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-4">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  disabled={isCreating}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isCreating && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>Crear Cuenta</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeResetModal();
            }
          }}
        >
          <div
            ref={resetDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={resetTitleId}
            className="w-full max-w-md overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-[var(--shadow-lg)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] text-[var(--color-primary-text)]">
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 id={resetTitleId} className="text-base font-bold text-[var(--text-main)]">
                    Restablecer Contraseña
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">Cuenta: {resetTarget.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                disabled={isResetting}
                aria-label="Cerrar modal de restablecimiento"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-main)] disabled:opacity-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleResetSubmit} className="space-y-4 p-5" noValidate>
              <p className="rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] p-3 text-xs text-[var(--text-muted)]">
                Al confirmar, las sesiones activas de esta cuenta serán revocadas inmediatamente.
              </p>

              {resetError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--color-danger)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{resetError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor={resetInputId}
                  className="mb-1.5 block text-xs font-semibold text-[var(--text-main)]"
                >
                  Nueva contraseña *
                </label>
                <div className="relative">
                  <input
                    ref={resetInputRef}
                    id={resetInputId}
                    type={showResetPassword ? 'text' : 'password'}
                    minLength={8}
                    maxLength={100}
                    required
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    disabled={isResetting}
                    placeholder="Mínimo 8 caracteres"
                    className="min-h-[44px] w-full rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-main)] py-2 pl-3 pr-12 text-sm text-[var(--text-main)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((prev) => !prev)}
                    aria-label={
                      showResetPassword ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'
                    }
                    className="absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    {showResetPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p
                  className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                    resetPassword.length === 0
                      ? 'text-[var(--text-muted)]'
                      : resetMeetsPolicy
                        ? 'text-[var(--color-success)]'
                        : 'text-[var(--color-warning)]'
                  }`}
                >
                  {resetMeetsPolicy && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{PASSWORD_POLICY_HINT}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-color)] pt-4">
                <button
                  type="button"
                  onClick={closeResetModal}
                  disabled={isResetting}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-main)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-5 text-sm font-semibold text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isResetting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>Guardar Contraseña</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
