import type { TranslationKey } from '@/i18n';
import type { AdminRouteKey } from '@/lib/rbac';
import type {
  CanonicalRole,
  IntegrationProvider,
  ManualPaymentMethodCode,
  OrderChannel,
  OrderStatus,
  PaymentMethodCode
} from '@/types/api';

export const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,100}$/;

export const PASSWORD_POLICY_HINT =
  'Mínimo 8 caracteres (máx. 100), con al menos una mayúscula, una minúscula y un número.';

export const ROLE_LABELS: Record<CanonicalRole, string> = {
  PLATFORM_ADMIN: 'Admin Plataforma',
  TENANT_ADMIN: 'Admin General',
  BRANCH_ADMIN: 'Admin Local',
  STAFF: 'Staff Operativo',
  KDS_OPERATOR: 'Operador KDS',
  CLIENT: 'Cliente'
};

export interface OrderStatusMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
}

export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusMeta> = {
  RECEIVED: {
    label: 'Recibido',
    badgeClass:
      'border border-[var(--color-warning)]/35 bg-[var(--color-warning-bg)] text-[var(--color-warning)]',
    dotClass: 'bg-[var(--color-warning)]'
  },
  COOKING: {
    label: 'En Cocina',
    badgeClass:
      'border border-[var(--color-primary)]/35 bg-[var(--color-primary)]/12 text-[var(--color-primary-text)]',
    dotClass: 'bg-[var(--color-primary)]'
  },
  READY: {
    label: 'Listo para Entrega',
    badgeClass:
      'border border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]',
    dotClass: 'bg-[var(--color-success)]'
  },
  ON_WAY: {
    label: 'En Reparto',
    badgeClass:
      'border border-[var(--color-secondary)]/35 bg-[var(--color-secondary)]/12 text-[var(--color-secondary-text)]',
    dotClass: 'bg-[var(--color-secondary)]'
  },
  DELIVERED: {
    label: 'Entregado',
    badgeClass:
      'border border-[var(--color-success)]/35 bg-[var(--color-success-bg)] text-[var(--color-success)]',
    dotClass: 'bg-[var(--color-success)]'
  },
  CANCELLED: {
    label: 'Cancelado',
    badgeClass:
      'border border-[var(--color-danger)]/35 bg-[var(--color-danger-bg)] text-[var(--color-danger)]',
    dotClass: 'bg-[var(--color-danger)]'
  }
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodCode | ManualPaymentMethodCode, string> = {
  MERCADOPAGO: 'Mercado Pago',
  TRANSBANK: 'Transbank Webpay',
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA: 'Transferencia',
  DEBITO: 'Tarjeta Débito',
  CREDITO: 'Tarjeta Crédito'
};

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  WEB: 'Tienda Web',
  PRESENCIAL: 'Presencial',
  WHATSAPP: 'WhatsApp',
  INSTAGRAM: 'Instagram',
  TELEFONO: 'Teléfono',
  IN_STORE: 'En Local'
};

export interface IntegrationProviderMeta {
  label: string;
  description: string;
  category: 'payments' | 'maps' | 'email' | 'dte';
}

export const INTEGRATION_PROVIDER_META: Record<IntegrationProvider, IntegrationProviderMeta> = {
  MERCADOPAGO: {
    label: 'Mercado Pago',
    description: 'Checkout Pro y confirmación automática vía webhooks.',
    category: 'payments'
  },
  TRANSBANK: {
    label: 'Transbank Webpay Plus',
    description: 'Pagos con tarjetas de débito y crédito en Chile.',
    category: 'payments'
  },
  GOOGLE_MAPS: {
    label: 'Google Maps & Routes',
    description: 'Autocompletado de direcciones, mapas de reparto y cotización por km.',
    category: 'maps'
  },
  RESEND_SMTP: {
    label: 'Resend / Correo Transaccional',
    description: 'Notificaciones de pedidos, verificación de correo y recuperación de acceso.',
    category: 'email'
  },
  DTE_SII: {
    label: 'Facturación Electrónica DTE SII',
    description: 'Emisión de Boletas y Facturas electrónicas integradas al SII.',
    category: 'dte'
  }
};

export type AdminNavIconKey =
  | 'kanban'
  | 'kds'
  | 'ventas-manuales'
  | 'productos'
  | 'sucursales'
  | 'cupones'
  | 'clientes'
  | 'historial'
  | 'analiticas'
  | 'configuracion';

export type AdminNavGroup = 'ops' | 'manage' | 'reports';

export interface AdminNavItem {
  key: AdminRouteKey;
  href: string;
  labelKey: TranslationKey;
  iconKey: AdminNavIconKey;
  group: AdminNavGroup;
}

export const ADMIN_NAV_GROUP_LABELS: Record<AdminNavGroup, string> = {
  ops: 'Operación en Vivo',
  manage: 'Catálogo y Clientes',
  reports: 'Reportes y Sistema'
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    key: 'kanban',
    href: '/admin/kanban',
    labelKey: 'adminNav.kanban',
    iconKey: 'kanban',
    group: 'ops'
  },
  {
    key: 'kds',
    href: '/admin/kds',
    labelKey: 'adminNav.kds',
    iconKey: 'kds',
    group: 'ops'
  },
  {
    key: 'ventas-manuales',
    href: '/admin/ventas-manuales',
    labelKey: 'adminNav.manualPos',
    iconKey: 'ventas-manuales',
    group: 'ops'
  },
  {
    key: 'productos',
    href: '/admin/productos',
    labelKey: 'adminNav.products',
    iconKey: 'productos',
    group: 'manage'
  },
  {
    key: 'sucursales',
    href: '/admin/sucursales',
    labelKey: 'adminNav.branches',
    iconKey: 'sucursales',
    group: 'manage'
  },
  {
    key: 'cupones',
    href: '/admin/cupones',
    labelKey: 'adminNav.coupons',
    iconKey: 'cupones',
    group: 'manage'
  },
  {
    key: 'clientes',
    href: '/admin/clientes',
    labelKey: 'adminNav.customers',
    iconKey: 'clientes',
    group: 'manage'
  },
  {
    key: 'historial',
    href: '/admin/historial',
    labelKey: 'adminNav.history',
    iconKey: 'historial',
    group: 'reports'
  },
  {
    key: 'analiticas',
    href: '/admin/analiticas',
    labelKey: 'adminNav.analytics',
    iconKey: 'analiticas',
    group: 'reports'
  },
  {
    key: 'configuracion',
    href: '/admin/configuracion',
    labelKey: 'adminNav.settings',
    iconKey: 'configuracion',
    group: 'reports'
  }
];

export const ADMIN_ROUTE_TITLES: Record<AdminRouteKey, string> = {
  kanban: 'Kanban Pedidos en Vivo',
  kds: 'Cocina KDS',
  'ventas-manuales': 'POS Ventas Manuales',
  productos: 'Gestión de Productos y Modificadores',
  sucursales: 'Sucursales y Zonas de Reparto',
  cupones: 'Cupones y Promociones',
  clientes: 'Clientes, Fidelización y Soporte',
  historial: 'Historial de Pedidos',
  analiticas: 'Analíticas y Auditoría',
  configuracion: 'Configuración e Integraciones'
};

const ROUTE_SEGMENT_MAP: Record<string, AdminRouteKey> = {
  kanban: 'kanban',
  kds: 'kds',
  'ventas-manuales': 'ventas-manuales',
  productos: 'productos',
  sucursales: 'sucursales',
  cupones: 'cupones',
  clientes: 'clientes',
  historial: 'historial',
  analiticas: 'analiticas',
  configuracion: 'configuracion'
};

export function getAdminRouteKeyFromPathname(pathname: string | null | undefined): AdminRouteKey | null {
  if (!pathname) {
    return null;
  }
  const normalized = pathname.replace(/\/+$/, '');
  if (!normalized.startsWith('/admin/')) {
    return null;
  }
  const segment = normalized.slice('/admin/'.length).split('/')[0] ?? '';
  return ROUTE_SEGMENT_MAP[segment] ?? null;
}

export function formatCLP(amount: number | null | undefined): string {
  const safe = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      maximumFractionDigits: 0
    }).format(safe);
  } catch {
    return `$${Math.round(safe).toLocaleString('es-CL')}`;
  }
}

export function formatSantiagoTime(
  value: string | number | Date,
  options: { includeSeconds?: boolean } = {}
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      hour: '2-digit',
      minute: '2-digit',
      second: options.includeSeconds ? '2-digit' : undefined,
      hour12: false
    }).format(date);
  } catch {
    return '';
  }
}

export function formatSantiagoDate(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date);
  } catch {
    return '';
  }
}

export function formatSantiagoDateTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date);
  } catch {
    return '';
  }
}

export function buildWhatsAppUrl(phone: string | null | undefined, message?: string): string | null {
  if (!phone) {
    return null;
  }
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length < 8) {
    return null;
  }
  let normalized = digits;
  if (digits.length === 9 && digits.startsWith('9')) {
    normalized = `56${digits}`;
  } else if (digits.length === 8) {
    normalized = `569${digits}`;
  }
  const baseUrl = `https://wa.me/${normalized}`;
  if (message && message.trim().length > 0) {
    return `${baseUrl}?text=${encodeURIComponent(message.trim())}`;
  }
  return baseUrl;
}
