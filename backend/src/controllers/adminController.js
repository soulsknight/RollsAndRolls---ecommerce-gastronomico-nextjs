const bcrypt = require('bcryptjs');
const { prisma, logAuditAction } = require('../config/db');
const { calculateServerItemPrice } = require('../modules/orders/orderCalculation.service');
const { allocateOrderNumber } = require('../modules/orders/orderNumber.service');
const { publishOrderEventSafe } = require('../modules/orders/orderEvents.service');

/** M5.2: avisa a Kanban/KDS (sin PII) que una venta manual apareció o cambió. */
function notifyManualOrderEvent(type, order, tenantId) {
  publishOrderEventSafe({
    type,
    tenantId,
    branchId: order.branchId || null,
    orderId: order.id,
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    version: order.version
  });
}
const { getStoreContent } = require('../config/storeContentHelper');
const { sendOrderConfirmationEmail, sendEmailDiagnosticTest } = require('../config/mailer');
const { resolveFrontendBaseUrl } = require('../config/urlUtils');
const { PUBLIC_BRANCH_SELECT } = require('../config/branchSelect');
const { validateAndNormalizeEmail } = require('../config/emailSecurity');
const { runEmailDiagnostics } = require('../services/emailDnsDiagnostics');
const { USER_PUBLIC_SELECT, USER_SUMMARY_SELECT } = require('../shared/security/userSelect');
const {
  INTERNAL_ROLES,
  isBranchScopedRole,
  isPlatformAdminRole,
  normalizeRole
} = require('../modules/auth/rbac');

const SANTIAGO_TZ = 'America/Santiago';

// AUD-08: instancias únicas de Intl.DateTimeFormat (crearlas por invocación es muy costoso en bucles).
const SANTIAGO_DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: SANTIAGO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function formatSantiagoDateYYYYMMDD(date = new Date()) {
  return SANTIAGO_DAY_FORMATTER.format(new Date(date));
}

const SANTIAGO_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: SANTIAGO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

function formatSantiagoDateTime(date = new Date()) {
  const parts = SANTIAGO_DATETIME_FORMATTER.formatToParts(new Date(date));
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hh}:${get('minute')}:${get('second')}`;
}

/**
 * H-09: Convierte un YYYY-MM-DD local de America/Santiago al instante UTC de inicio (00:00:00.000)
 * o fin (23:59:59.999) del día, respetando automáticamente el cambio de horario (-03 / -04).
 */
function santiagoDateBoundaryToUtc(yyyyMmDd, endOfDay = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(yyyyMmDd || '').trim());
  if (!m) return null;
  const [, y, mo, d] = m.map(Number);
  const hh = endOfDay ? 23 : 0;
  const mm = endOfDay ? 59 : 0;
  const ss = endOfDay ? 59 : 0;
  const ms = endOfDay ? 999 : 0;

  const guessUtcMs = Date.UTC(y, mo - 1, d, hh + 3, mm, ss, ms);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SANTIAGO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(guessUtcMs));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  const tzHour = get('hour') === 24 ? 0 : get('hour');
  const tzAsUtcMs = Date.UTC(get('year'), get('month') - 1, get('day'), tzHour, get('minute'), get('second'), ms);
  const targetAsUtcMs = Date.UTC(y, mo - 1, d, hh, mm, ss, ms);
  return new Date(guessUtcMs + (targetAsUtcMs - tzAsUtcMs));
}

// GET /api/admin/users (Exclusivo TENANT_ADMIN)
async function listInternalUsers(req, res) {
  try {
    const users = await prisma.user.findMany({
      where: {
        role: { in: INTERNAL_ROLES.filter((r) => r !== 'PLATFORM_ADMIN') }
      },
      select: {
        ...USER_SUMMARY_SELECT,
        createdAt: true,
        branch: { select: PUBLIC_BRANCH_SELECT }
      },
      orderBy: { createdAt: 'asc' }
    });

    const safeUsers = users.map((u) => ({
      id: u.id,
      tenantId: u.tenantId,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName || '',
      role: normalizeRole(u.role),
      branchId: u.branchId || null,
      branchName: u.branch?.name || 'Todas las Sucursales (Global)',
      branchCommune: u.branch?.commune || 'Global',
      isActive: u.isActive !== false,
      createdAt: u.createdAt
    }));

    return res.json({ users: safeUsers });
  } catch (err) {
    console.error('Error en listInternalUsers:', err.message);
    return res.status(500).json({ error: 'Error al listar cuentas internas.' });
  }
}

// POST /api/admin/users (Exclusivo TENANT_ADMIN - Hash con bcryptjs 12 rounds)
async function createInternalUser(req, res) {
  try {
    const {
      email,
      password,
      firstName = 'Encargado',
      lastName = 'Sucursal',
      role = 'BRANCH_ADMIN',
      branchId = null
    } = req.body || {};

    const cleanEmail = String(email || '').toLowerCase().trim();
    const rawPass = String(password || '');

    if (!cleanEmail || rawPass.length < 8) {
      return res.status(400).json({
        error: 'Ingresa un correo corporativo válido y una contraseña de al menos 8 caracteres.'
      });
    }

    const cleanRole = normalizeRole(role);
    if (cleanRole === 'PLATFORM_ADMIN' || cleanRole === 'CLIENT') {
      return res.status(403).json({
        error: 'No está permitido asignar ese rol desde la gestión de usuarios del tenant.'
      });
    }

    const needsBranch = isBranchScopedRole(cleanRole);
    if (needsBranch && !branchId) {
      return res.status(400).json({
        error: 'Debes seleccionar la sucursal asignada para este rol operativo.'
      });
    }

    if (needsBranch && branchId) {
      const targetBranch = await prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true }
      });
      if (!targetBranch) {
        return res.status(404).json({ error: 'La sucursal seleccionada no existe en este tenant.' });
      }
    }

    const passwordHash = await bcrypt.hash(rawPass, 12);

    const existing = await prisma.user.findFirst({
      where: { email: cleanEmail },
      select: { id: true }
    });
    if (existing) {
      return res.status(400).json({ error: 'Ya existe una cuenta con ese correo corporativo.' });
    }

    const created = await prisma.user.create({
      data: {
        tenantId: req.tenantId || req.user.tenantId,
        email: cleanEmail,
        passwordHash,
        firstName: String(firstName).trim(),
        lastName: String(lastName || '').trim(),
        role: cleanRole,
        branchId: needsBranch ? branchId : null,
        isActive: true,
        tokenVersion: 0
      },
      select: {
        ...USER_SUMMARY_SELECT,
        branch: { select: PUBLIC_BRANCH_SELECT }
      }
    });

    await logAuditAction({
      userId: req.user.id,
      branchId: created.branchId,
      action: 'CREATE_USER',
      details: `Administrador creó cuenta corporativa ${created.email} (${created.role}${
        created.branch ? ` - ${created.branch.commune}` : ''
      })`
    });

    return res.status(201).json({
      message: `Cuenta corporativa ${created.email} creada exitosamente.`,
      user: {
        id: created.id,
        tenantId: created.tenantId,
        email: created.email,
        role: normalizeRole(created.role),
        branchId: created.branchId,
        branchCommune: created.branch?.commune || 'Global',
        isActive: created.isActive
      }
    });
  } catch (err) {
    console.error('Error en createInternalUser:', err.message);
    return res.status(500).json({ error: 'No se pudo crear la cuenta corporativa.' });
  }
}

// PATCH /api/admin/users/:id/reset-password (Exclusivo TENANT_ADMIN - bcrypt 12 rounds + revocación sesiones)
async function resetInternalUserPassword(req, res) {
  try {
    const { id } = req.params;
    const { newPassword } = req.body || {};
    const rawPass = String(newPassword || '');

    if (rawPass.length < 8) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
    }

    const existing = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true, branchId: true }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }
    if (isPlatformAdminRole(existing.role) && !isPlatformAdminRole(req.user.role)) {
      return res.status(403).json({ error: 'No puedes modificar una cuenta PLATFORM_ADMIN.' });
    }

    const passwordHash = await bcrypt.hash(rawPass, 12);
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const userUpdated = await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
          failedLoginAttempts: 0,
          lockedUntil: null
        },
        select: { id: true, email: true, branchId: true }
      });

      await tx.passwordResetToken.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: now }
      });

      return userUpdated;
    });

    await logAuditAction({
      userId: req.user.id,
      branchId: updated.branchId,
      action: 'RESET_PASSWORD',
      details: `Administrador restableció contraseña de ${updated.email} e invalidó sesiones previas`
    });

    return res.json({
      message: `Contraseña restablecida exitosamente para ${updated.email}.`
    });
  } catch (err) {
    console.error('Error en resetInternalUserPassword:', err.message);
    return res.status(500).json({ error: 'Error al restablecer la contraseña.' });
  }
}

// PATCH /api/admin/users/:id/toggle-active (Exclusivo TENANT_ADMIN)
async function toggleInternalUserActive(req, res) {
  try {
    const { id } = req.params;
    const { isActive } = req.body || {};

    const nextStateRequested = isActive !== undefined ? Boolean(isActive) : null;
    const isSelfSuspension =
      String(id) === String(req.user.id) && (nextStateRequested === false || nextStateRequested === null);
    if (isSelfSuspension) {
      return res.status(400).json({ error: 'No puedes suspender tu propia cuenta de administrador.' });
    }

    const existing = await prisma.user.findUnique({
      where: { id },
      select: USER_PUBLIC_SELECT
    });
    if (!existing) return res.status(404).json({ error: 'Usuario no encontrado.' });

    if (isPlatformAdminRole(existing.role) && !isPlatformAdminRole(req.user.role)) {
      return res.status(403).json({ error: 'No puedes modificar una cuenta PLATFORM_ADMIN.' });
    }

    const nextState = isActive !== undefined ? Boolean(isActive) : !existing.isActive;
    // AUD-25: select público sin passwordHash
    const updated = await prisma.user.update({
      where: { id },
      data: {
        isActive: nextState,
        ...(nextState ? {} : { tokenVersion: { increment: 1 } })
      },
      select: USER_PUBLIC_SELECT
    });

    await logAuditAction({
      userId: req.user.id,
      branchId: updated.branchId,
      action: 'TOGGLE_USER_STATUS',
      details: `Cuenta ${updated.email} marcada como ${updated.isActive ? 'Activa' : 'Suspendida'}`
    });

    return res.json({
      message: `Cuenta ${updated.email} ahora está ${updated.isActive ? 'Activa' : 'Suspendida'}.`,
      user: updated
    });
  } catch (_err) {
    return res.status(500).json({ error: 'Error cambiando estado de la cuenta.' });
  }
}

/**
 * GET /api/admin/analytics/history?from=2026-11-01&to=2026-11-19&branchId=...
 * Endpoint único protegido para Dashboard Histórico + Chart.js + Exportación CSV + Bitácora AuditLog
 * - Si quien consulta es BRANCH_ADMIN, el backend fuerza su propio branchId.
 */
async function getAnalyticsHistory(req, res) {
  try {
    // El SQL crudo NO pasa por el guard de tenant de Prisma: cada consulta debe filtrar tenantId explícitamente.
    const analyticsTenantId = req.tenantId || req.user.tenantId;
    const filterBranchId =
      req.enforcedBranchId ||
      (req.query.branchId && req.query.branchId !== 'ALL' ? String(req.query.branchId) : null);

    const now = new Date();
    const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const parsedFrom = req.query.from
      ? santiagoDateBoundaryToUtc(req.query.from, false) || new Date(`${req.query.from}T00:00:00.000Z`)
      : defaultFrom;
    const parsedTo = req.query.to
      ? santiagoDateBoundaryToUtc(req.query.to, true) || new Date(`${req.query.to}T23:59:59.999Z`)
      : now;
    const fromDate = parsedFrom;
    const toDate = parsedTo;

    const rangeFrom = isNaN(fromDate.getTime()) ? defaultFrom : fromDate;
    const rangeTo = isNaN(toDate.getTime()) ? now : toDate;
    const hourSlots = ['11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00'];
    const EXPORT_ROWS_LIMIT = 500;

    // AUD-08 + AUD-32: agregación SQL directa sobre columnas TIMESTAMPTZ en zona America/Santiago.
    const auditWhere = filterBranchId ? { branchId: filterBranchId } : {};
    const orderWhere = {
      tenantId: analyticsTenantId,
      createdAt: { gte: rangeFrom, lte: rangeTo },
      ...(filterBranchId ? { branchId: filterBranchId } : {})
    };

    const [
      kpiRows,
      dailyBranchRows,
      hourlyRows,
      channelRows,
      paymentRows,
      topProductRows,
      exportSample,
      branches,
      auditLogs
    ] = await Promise.all([
      prisma.$queryRaw`
        SELECT
          COUNT(*) FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED')::int AS completed_count,
          COUNT(*) FILTER (WHERE "orderStatus" = 'CANCELLED' OR "paymentStatus" = 'FAILED')::int AS cancelled_count,
          COALESCE(SUM("totalAmount") FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'), 0)::bigint AS gross_revenue,
          COALESCE(SUM("discountTotal") FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'), 0)::bigint AS discount_total,
          COALESCE(SUM("deliveryFee") FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'), 0)::bigint AS delivery_revenue,
          COUNT(*) FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED' AND "deliveryType" = 'DELIVERY')::int AS delivery_count,
          COUNT(*) FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED' AND "deliveryType" = 'PICKUP')::int AS pickup_count,
          COUNT(*) FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED' AND "paymentMethod" = 'MERCADOPAGO')::int AS mp_count,
          COUNT(*) FILTER (WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED' AND "paymentMethod" = 'TRANSBANK')::int AS tbk_count,
          ROUND(AVG(EXTRACT(EPOCH FROM (COALESCE("readyAt", "deliveredAt") - COALESCE("paidAt", "createdAt"))) / 60.0)
            FILTER (
              WHERE "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'
                AND COALESCE("readyAt", "deliveredAt") IS NOT NULL
                AND EXTRACT(EPOCH FROM (COALESCE("readyAt", "deliveredAt") - COALESCE("paidAt", "createdAt"))) / 60.0 > 0
                AND EXTRACT(EPOCH FROM (COALESCE("readyAt", "deliveredAt") - COALESCE("paidAt", "createdAt"))) / 60.0 < 240
            ))::int AS avg_prep_minutes
        FROM "Order"
        WHERE "tenantId" = ${analyticsTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND (${filterBranchId}::text IS NULL OR "branchId" = ${filterBranchId})
      `,
      prisma.$queryRaw`
        SELECT
          to_char("createdAt" AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS day,
          COALESCE("branchId", 'branch-rancagua') AS branch_id,
          COALESCE(SUM("totalAmount"), 0)::bigint AS revenue,
          COUNT(*)::int AS orders_count
        FROM "Order"
        WHERE "tenantId" = ${analyticsTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'
          AND (${filterBranchId}::text IS NULL OR "branchId" = ${filterBranchId})
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `,
      prisma.$queryRaw`
        SELECT
          EXTRACT(HOUR FROM ("createdAt" AT TIME ZONE 'America/Santiago'))::int AS hour,
          COUNT(*)::int AS cnt
        FROM "Order"
        WHERE "tenantId" = ${analyticsTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND (${filterBranchId}::text IS NULL OR "branchId" = ${filterBranchId})
        GROUP BY 1
      `,
      prisma.$queryRaw`
        SELECT
          COALESCE("channel"::text, 'WEB') AS channel,
          COALESCE(SUM("totalAmount"), 0)::bigint AS revenue,
          COUNT(*)::int AS orders_count
        FROM "Order"
        WHERE "tenantId" = ${analyticsTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'
          AND (${filterBranchId}::text IS NULL OR "branchId" = ${filterBranchId})
        GROUP BY 1
        ORDER BY 2 DESC
      `,
      prisma.$queryRaw`
        SELECT
          COALESCE("paymentMethod"::text, 'OTRO') AS payment_method,
          COALESCE(SUM("totalAmount"), 0)::bigint AS revenue,
          COUNT(*)::int AS orders_count
        FROM "Order"
        WHERE "tenantId" = ${analyticsTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND "paymentStatus" = 'PAID' AND "orderStatus" <> 'CANCELLED'
          AND (${filterBranchId}::text IS NULL OR "branchId" = ${filterBranchId})
        GROUP BY 1
        ORDER BY 2 DESC
      `,
      prisma.$queryRaw`
        SELECT
          COALESCE(oi."productName", oi."productId") AS product_name,
          COALESCE(SUM(oi.quantity), 0)::int AS quantity_sold,
          COALESCE(SUM(oi."unitPrice"::bigint * oi.quantity), 0)::bigint AS revenue
        FROM "OrderItem" oi
        INNER JOIN "Order" o ON o.id = oi."orderId"
        WHERE o."tenantId" = ${analyticsTenantId}
          AND o."createdAt" >= ${rangeFrom} AND o."createdAt" <= ${rangeTo}
          AND o."paymentStatus" = 'PAID' AND o."orderStatus" <> 'CANCELLED'
          AND (${filterBranchId}::text IS NULL OR o."branchId" = ${filterBranchId})
        GROUP BY 1
        ORDER BY 2 DESC
        LIMIT 8
      `,
      prisma.order.findMany({
        where: orderWhere,
        select: {
          orderNumber: true,
          createdAt: true,
          deliveryType: true,
          paymentMethod: true,
          paymentStatus: true,
          orderStatus: true,
          subtotal: true,
          discountTotal: true,
          deliveryFee: true,
          totalAmount: true,
          addressSnapshotJson: true,
          branch: { select: { commune: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: EXPORT_ROWS_LIMIT
      }),
      prisma.branch.findMany({ select: PUBLIC_BRANCH_SELECT, orderBy: { createdAt: 'asc' } }),
      prisma.auditLog.findMany({
        where: auditWhere,
        include: {
          user: { select: USER_SUMMARY_SELECT },
          branch: { select: PUBLIC_BRANCH_SELECT }
        },
        orderBy: { createdAt: 'desc' },
        take: 60
      })
    ]);

    const kpi = kpiRows[0] || {};
    const completedOrdersCount = Number(kpi.completed_count || 0);
    const cancelledOrdersCount = Number(kpi.cancelled_count || 0);
    const grossRevenueCLP = Number(kpi.gross_revenue || 0);
    const discountTotalCLP = Number(kpi.discount_total || 0);
    const deliveryRevenueCLP = Number(kpi.delivery_revenue || 0);
    const averageTicketCLP = completedOrdersCount > 0 ? Math.round(grossRevenueCLP / completedOrdersCount) : 0;
    const avgPrepMinutes = kpi.avg_prep_minutes != null ? Number(kpi.avg_prep_minutes) : 28;

    const branchTotals = new Map();
    const dayTotals = new Map();
    const dayBranchTotals = new Map();
    for (const row of dailyBranchRows) {
      const rev = Number(row.revenue || 0);
      const cnt = Number(row.orders_count || 0);
      const bId = row.branch_id;
      const day = row.day;

      const bt = branchTotals.get(bId) || { revenue: 0, count: 0 };
      bt.revenue += rev;
      bt.count += cnt;
      branchTotals.set(bId, bt);

      dayTotals.set(day, (dayTotals.get(day) || 0) + rev);
      dayBranchTotals.set(`${day}|${bId}`, rev);
    }

    const revenueByBranch = branches.map((b) => {
      const bt = branchTotals.get(b.id) || { revenue: 0, count: 0 };
      return {
        branchId: b.id,
        branchName: b.name,
        commune: b.commune,
        revenueCLP: bt.revenue,
        ordersCount: bt.count
      };
    });

    const dateKeySet = new Set(dayTotals.keys());
    if (dateKeySet.size === 0) {
      for (let i = 6; i >= 0; i--) {
        dateKeySet.add(formatSantiagoDateYYYYMMDD(new Date(now.getTime() - i * 86400000)));
      }
    }
    const sortedDays = [...dateKeySet].sort();
    const totalSeries = sortedDays.map((day) => dayTotals.get(day) || 0);
    const byBranchSeries = {};
    for (const b of branches) {
      byBranchSeries[b.commune] = sortedDays.map((day) => dayBranchTotals.get(`${day}|${b.id}`) || 0);
    }

    const hourCounts = new Array(hourSlots.length).fill(0);
    for (const row of hourlyRows) {
      const idx = Math.max(0, Math.min(hourSlots.length - 1, Number(row.hour) - 11));
      hourCounts[idx] += Number(row.cnt || 0);
    }

    const exportRows = exportSample.map((o) => {
      const snap = o.addressSnapshotJson || {};
      return {
        orderNumber: o.orderNumber,
        date: formatSantiagoDateTime(o.createdAt),
        branch: o.branch?.commune || snap.branchCommune || 'Sin sucursal',
        customer: snap.customerName || 'Cliente',
        phone: snap.customerPhone || '',
        deliveryType: o.deliveryType,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        subtotal: o.subtotal,
        discountTotal: o.discountTotal,
        deliveryFee: o.deliveryFee,
        totalAmount: o.totalAmount
      };
    });

    const formattedAuditLogs = auditLogs.map((log) => {
      const resolvedBranch = log.branch || (log.branchId ? branches.find((b) => b.id === log.branchId) : null);
      return {
        id: log.id,
        branchId: log.branchId || null,
        action: log.action,
        details: log.details,
        userEmail: log.user?.email || 'Admin',
        branchCommune: resolvedBranch?.commune || 'Global',
        createdAt: log.createdAt
      };
    });

    return res.json({
      enforcedBranchId: req.enforcedBranchId || null,
      selectedBranchId: filterBranchId || 'ALL',
      kpis: {
        grossRevenueCLP,
        discountTotalCLP,
        deliveryRevenueCLP,
        averageTicketCLP,
        completedOrdersCount,
        cancelledOrdersCount,
        avgPrepMinutes
      },
      revenueByBranch,
      dailySeries: {
        labels: sortedDays,
        totalSeries,
        byBranchSeries
      },
      hourlyDistribution: {
        labels: hourSlots,
        counts: hourCounts
      },
      deliverySplit: {
        deliveryCount: Number(kpi.delivery_count || 0),
        pickupCount: Number(kpi.pickup_count || 0)
      },
      paymentSplit: {
        mercadopagoCount: Number(kpi.mp_count || 0),
        transbankCount: Number(kpi.tbk_count || 0)
      },
      revenueByChannel: channelRows.map((r) => ({
        channel: r.channel,
        revenueCLP: Number(r.revenue || 0),
        ordersCount: Number(r.orders_count || 0)
      })),
      revenueByPaymentMethod: paymentRows.map((r) => ({
        paymentMethod: r.payment_method,
        revenueCLP: Number(r.revenue || 0),
        ordersCount: Number(r.orders_count || 0)
      })),
      topProducts: topProductRows.map((r) => ({
        productName: r.product_name,
        quantitySold: Number(r.quantity_sold || 0),
        revenueCLP: Number(r.revenue || 0)
      })),
      exportRows,
      exportRowsLimit: EXPORT_ROWS_LIMIT,
      auditLogs: formattedAuditLogs
    });
  } catch (err) {
    console.error('Error en getAnalyticsHistory:', err.message);
    return res.status(500).json({ error: 'Error calculando analíticas históricas.' });
  }
}

/**
 * GET /api/admin/orders/history
 * Historial de compras (órdenes finalizadas) con filtros combinables.
 * Query params: branchId, status (DELIVERED/CANCELLED/etc), deliveryType, dateFrom, dateTo, q (búsqueda), page, limit
 */
async function getOrderHistory(req, res) {
  try {
    const filterBranchId =
      req.enforcedBranchId ||
      (req.query.branchId && req.query.branchId !== 'ALL' ? String(req.query.branchId) : null);

    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : null;
    const deliveryFilter = req.query.deliveryType ? String(req.query.deliveryType).toUpperCase() : null;
    const q = req.query.q ? String(req.query.q).toLowerCase().trim() : '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

    const now = new Date();
    const defaultFrom = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const fromDate = req.query.dateFrom
      ? santiagoDateBoundaryToUtc(req.query.dateFrom, false) || new Date(`${req.query.dateFrom}T00:00:00.000Z`)
      : defaultFrom;
    const toDate = req.query.dateTo
      ? santiagoDateBoundaryToUtc(req.query.dateTo, true) || new Date(`${req.query.dateTo}T23:59:59.999Z`)
      : now;

    const rangeFrom = isNaN(fromDate.getTime()) ? defaultFrom : fromDate;
    const rangeTo = isNaN(toDate.getTime()) ? now : toDate;
    const historyTenantId = req.tenantId || req.user.tenantId;
    const where = {
      tenantId: historyTenantId,
      createdAt: { gte: rangeFrom, lte: rangeTo },
      ...(filterBranchId ? { branchId: filterBranchId } : {}),
      ...(statusFilter ? { orderStatus: statusFilter } : {}),
      ...(deliveryFilter ? { deliveryType: deliveryFilter } : {})
    };

    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const matches = await prisma.$queryRaw`
        SELECT id FROM "Order"
        WHERE "tenantId" = ${historyTenantId}
          AND "createdAt" >= ${rangeFrom} AND "createdAt" <= ${rangeTo}
          AND (
            lower(id) LIKE ${like}
            OR ("orderNumber"::text) LIKE ${like}
            OR ('#' || "orderNumber"::text) LIKE ${like}
            OR lower(coalesce("externalReference", '')) LIKE ${like}
            OR lower(coalesce("couponCode", '')) LIKE ${like}
            OR lower(coalesce("addressSnapshotJson"->>'customerName', '')) LIKE ${like}
            OR lower(coalesce("addressSnapshotJson"->>'customerEmail', '')) LIKE ${like}
            OR lower(coalesce("addressSnapshotJson"->>'customerPhone', '')) LIKE ${like}
          )
        LIMIT 5000`;
      where.id = { in: matches.map((m) => m.id) };
    }

    const [total, paged] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        select: {
          id: true,
          orderNumber: true,
          branchId: true,
          createdAt: true,
          channel: true,
          registeredBy: true,
          registeredByName: true,
          registeredByRut: true,
          addressSnapshotJson: true,
          deliveryType: true,
          deliveryFee: true,
          subtotal: true,
          discountTotal: true,
          totalAmount: true,
          couponCode: true,
          paymentMethod: true,
          paymentStatus: true,
          orderStatus: true,
          externalReference: true,
          customerNotes: true,
          paidAt: true,
          readyAt: true,
          deliveredAt: true,
          branch: { select: { commune: true, name: true } },
          items: {
            select: {
              id: true,
              productId: true,
              productName: true,
              unitPrice: true,
              quantity: true,
              customizationsJson: true
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      })
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    const rows = paged.map((o) => {
      const snap = o.addressSnapshotJson || {};
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        branchId: o.branchId || null,
        createdAt: o.createdAt,
        channel: o.channel || 'WEB',
        registeredBy: o.registeredBy || null,
        registeredByName: o.registeredByName || null,
        registeredByRut: o.registeredByRut || null,
        branchCommune: o.branch?.commune || snap.branchCommune || 'N/A',
        branchName: o.branch?.name || snap.branchName || 'N/A',
        customerName: snap.customerName || 'Cliente',
        customerPhone: snap.customerPhone || '',
        customerEmail: snap.customerEmail || '',
        streetAndNumber: snap.streetAndNumber || '',
        apartmentOrFloor: snap.apartmentOrFloor || '',
        deliveryNotes: snap.deliveryNotes || '',
        deliveryType: o.deliveryType,
        deliveryFee: o.deliveryFee,
        subtotal: o.subtotal,
        discountTotal: o.discountTotal,
        totalAmount: o.totalAmount,
        couponCode: o.couponCode || null,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        externalReference: o.externalReference || null,
        customerNotes: o.customerNotes || '',
        paidAt: o.paidAt || null,
        readyAt: o.readyAt || null,
        deliveredAt: o.deliveredAt || null,
        items: (o.items || []).map((it) => ({
          id: it.id,
          productId: it.productId,
          productName: it.productName,
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          customizationsJson: it.customizationsJson || {}
        }))
      };
    });

    return res.json({
      orders: rows,
      pagination: { page, limit, total, totalPages },
      enforcedBranchId: req.enforcedBranchId || null
    });
  } catch (err) {
    console.error('Error en getOrderHistory:', err.message);
    return res.status(500).json({ error: 'Error al obtener el historial de compras.' });
  }
}

/**
 * POST /api/admin/orders/:id/incident
 * Registra una nota de reclamo o incidencia en AuditLog.
 */
async function registerOrderIncident(req, res) {
  try {
    const { id } = req.params;
    const { note } = req.body || {};
    const cleanNote = String(note || '').trim();

    if (!cleanNote) {
      return res.status(400).json({ error: 'Debes escribir una nota de incidencia.' });
    }
    if (cleanNote.length > 500) {
      return res.status(400).json({ error: 'La nota no puede exceder 500 caracteres.' });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { branch: { select: PUBLIC_BRANCH_SELECT } }
    });

    if (!order) {
      return res.status(404).json({ error: 'Pedido no encontrado en el historial.' });
    }

    // BRANCH_ADMIN solo puede registrar incidencias en pedidos de su sucursal
    if (req.enforcedBranchId && order.branchId && order.branchId !== req.enforcedBranchId) {
      return res.status(403).json({ error: 'No tienes permiso para registrar incidencias en pedidos de otra sucursal.' });
    }

    await logAuditAction({
      userId: req.user.id,
      branchId: order.branchId || null,
      action: 'ORDER_INCIDENT',
      details: `Reclamo/Incidencia en Pedido #${order.orderNumber}: ${cleanNote}`
    });

    return res.json({
      message: `Incidencia registrada en AuditLog para el Pedido #${order.orderNumber}.`,
      orderNumber: order.orderNumber
    });
  } catch (err) {
    console.error('Error en registerOrderIncident:', err.message);
    return res.status(500).json({ error: 'Error al registrar la incidencia.' });
  }
}

/**
 * POST /api/admin/orders/manual
 * Estación Unificada de Caja (Registrar Venta -> Pedidos en Vivo):
 * - branchId: forzado al del BRANCH_ADMIN (req.enforcedBranchId) o elegido por SUPER_ADMIN.
 * - Calcula precios reales y desglose roll-por-roll (customizationsJson) en servidor.
 * - Por defecto envía la orden pagada a cocina (paymentStatus: 'PAID', orderStatus: 'COOKING')
 *   para que ingrese de inmediato a la columna EN COCINA de Pedidos en Vivo.
 * - Si el cliente entrega correo, dispara confirmación visual HTML de forma segura.
 */
async function createManualOrder(req, res) {
  try {
    const {
      branchId = null,
      items = [],
      channel = 'PRESENCIAL',
      paymentMethod = 'EFECTIVO',
      deliveryType = 'PICKUP',
      deliveryFee = null,
      customerName = '',
      customerPhone = '',
      customerEmail = '',
      streetAndNumber = '',
      apartmentOrFloor = '',
      deliveryNotes = '',
      notes = '',
      soldAt = null,
      registeredByName = '',
      registeredByRut = '',
      sendToKitchen = true
    } = req.body || {};

    // 1. Resolver sucursal objetivo (BRANCH_ADMIN siempre queda forzado a la suya)
    const requestedBranchId = req.enforcedBranchId || (branchId && branchId !== 'ALL' ? branchId : null);
    const manualSaleTenantId = req.tenantId || req.user.tenantId;
    // M5.4: sin sucursal indicada se usa la primera del TENANT (jamás un id fijo de otro negocio).
    const selectedBranch = await prisma.branch.findFirst({
      where: { tenantId: manualSaleTenantId, ...(requestedBranchId ? { id: requestedBranchId } : {}) },
      orderBy: { createdAt: 'asc' },
      select: PUBLIC_BRANCH_SELECT
    });
    const targetBranchId = selectedBranch ? selectedBranch.id : requestedBranchId;
    if (!targetBranchId) {
      return res.status(400).json({ error: 'Debes seleccionar la sucursal donde se registra la venta.' });
    }
    if (!selectedBranch) {
      return res.status(404).json({ error: 'La sucursal seleccionada no existe.' });
    }

    // 2. Validar comanda y canal de compra (acepta LOCAL como alias de PRESENCIAL compatible con Prisma)
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'La venta está vacía. Agrega al menos un producto.' });
    }

    const rawChannel = String(channel || 'PRESENCIAL').toUpperCase().trim();
    const normalizedChannel = rawChannel === 'LOCAL' || rawChannel === 'IN_STORE' ? 'PRESENCIAL' : rawChannel;
    const MANUAL_CHANNELS = ['PRESENCIAL', 'WHATSAPP', 'INSTAGRAM', 'TELEFONO'];
    if (!MANUAL_CHANNELS.includes(normalizedChannel)) {
      return res.status(400).json({
        error: 'Canal de compra inválido. Usa: LOCAL, WHATSAPP, INSTAGRAM o TELEFONO.'
      });
    }

    const MANUAL_PAYMENTS = ['EFECTIVO', 'DEBITO', 'CREDITO', 'TRANSFERENCIA', 'MERCADOPAGO'];
    const cleanPayment = String(paymentMethod || '').toUpperCase().trim();
    if (!MANUAL_PAYMENTS.includes(cleanPayment)) {
      return res.status(400).json({
        error: 'Medio de pago inválido. Usa: EFECTIVO, DEBITO, CREDITO o TRANSFERENCIA.'
      });
    }

    const cleanDeliveryType = deliveryType === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
    const cleanCustomerName = String(customerName || '').trim().slice(0, 80) || 'Cliente Local';
    const cleanCustomerPhone = String(customerPhone || '').trim().slice(0, 30);
    const rawCustomerEmail = String(customerEmail || '').trim().slice(0, 120);
    let cleanCustomerEmail = '';
    if (rawCustomerEmail) {
      const emailCheck = validateAndNormalizeEmail(rawCustomerEmail);
      if (!emailCheck.valid) {
        return res.status(400).json({
          error: emailCheck.reason || 'El correo electrónico del cliente no es válido.'
        });
      }
      cleanCustomerEmail = emailCheck.email;
    }
    const cleanStreet = String(streetAndNumber || '').trim().slice(0, 160);
    const cleanApt = String(apartmentOrFloor || '').trim().slice(0, 80);
    const cleanDeliveryNotes = String(deliveryNotes || '').trim().slice(0, 200);
    const cleanNotes = String(notes || '').trim().slice(0, 250);

    if (cleanDeliveryType === 'DELIVERY' && !cleanStreet) {
      return res.status(400).json({
        error: 'Debes indicar la dirección de entrega cuando la modalidad es DELIVERY.'
      });
    }

    // Responsable del registro (operador del turno): se guarda junto al email autenticado
    const cleanRegisteredByName = String(registeredByName || '').trim().slice(0, 80) || null;
    const cleanRegisteredByRut = String(registeredByRut || '').trim().slice(0, 20) || null;

    // Fecha/hora de la venta con fallback a now()
    let soldAtDate = new Date();
    if (soldAt) {
      const parsed = new Date(soldAt);
      if (!isNaN(parsed.getTime())) {
        soldAtDate = parsed;
      }
    }

    // 3-4. Validar comanda contra carta y stock local, recalculando precios y rollBreakdown en servidor
    const verified = await verifyManualSaleItems(items, targetBranchId, selectedBranch.commune);
    if (verified.error) {
      return res.status(400).json({ error: verified.error });
    }
    const { verifiedOrderItems, subtotal } = verified;

    // 5. Costo de envío: $0 en retiro, $1.500 (o tarifa base del local) en delivery
    let resolvedDeliveryFee = 0;
    if (cleanDeliveryType === 'DELIVERY') {
      if (deliveryFee !== null && deliveryFee !== undefined && !isNaN(Number(deliveryFee))) {
        resolvedDeliveryFee = Math.max(0, Math.round(Number(deliveryFee)));
      } else {
        resolvedDeliveryFee = Number(selectedBranch.deliveryBaseFee) || 1500;
      }
    }

    const discountTotal = 0;
    const totalAmount = Math.max(50, subtotal - discountTotal + resolvedDeliveryFee);

    // 6. Snapshot del cliente y datos de la orden de Caja
    const channelLabels = {
      PRESENCIAL: 'LOCAL',
      WHATSAPP: 'WHATSAPP',
      INSTAGRAM: 'INSTAGRAM',
      TELEFONO: 'TELEFONO'
    };

    const addressSnapshotJson = {
      label: channelLabels[normalizedChannel] || 'LOCAL',
      streetAndNumber:
        cleanDeliveryType === 'DELIVERY'
          ? cleanStreet
          : `${selectedBranch.name} (${selectedBranch.address})`,
      apartmentOrFloor: cleanDeliveryType === 'DELIVERY' ? cleanApt : '',
      deliveryNotes: cleanDeliveryType === 'DELIVERY' ? cleanDeliveryNotes : '',
      branchCommune: selectedBranch.commune,
      branchName: selectedBranch.name,
      customerName: cleanCustomerName,
      customerPhone: cleanCustomerPhone,
      customerEmail: cleanCustomerEmail,
      customerDocument: ''
    };

    // 7. Por defecto ingresa a cocina (COOKING) con pago acreditado (PAID)
    const shouldGoToKitchen = sendToKitchen !== false;
    const targetOrderStatus = shouldGoToKitchen ? 'COOKING' : 'DELIVERED';
    const registeredBy = req.user ? req.user.email || `${req.user.firstName || ''}`.trim() : 'admin';

    // M5.1: correlativo orderNumber propio del tenant, asignado dentro de la misma transacción.
    const createdOrder = await prisma.$transaction(async (tx) => {
      const orderNumber = await allocateOrderNumber(tx, req.tenantId || req.user.tenantId);
      return tx.order.create({
      data: {
        tenantId: req.tenantId || req.user.tenantId,
        orderNumber,
        userId: req.user ? req.user.id : null,
        branchId: targetBranchId,
        channel: normalizedChannel,
        registeredBy,
        registeredByName: cleanRegisteredByName,
        registeredByRut: cleanRegisteredByRut,
        deliveryType: cleanDeliveryType,
        deliveryFee: resolvedDeliveryFee,
        addressSnapshotJson,
        subtotal,
        discountTotal,
        totalAmount,
        couponCode: null,
        paymentMethod: cleanPayment,
        paymentStatus: 'PAID',
        orderStatus: targetOrderStatus,
        customerNotes: cleanNotes || null,
        createdAt: soldAtDate,
        paidAt: soldAtDate,
        readyAt: shouldGoToKitchen ? null : soldAtDate,
        deliveredAt: shouldGoToKitchen ? null : soldAtDate,
        items: {
          create: verifiedOrderItems
        }
      },
      include: { items: true, branch: { select: PUBLIC_BRANCH_SELECT } }
      });
    }, { maxWait: 10000, timeout: 15000 });
    notifyManualOrderEvent('ORDER_CREATED', createdOrder, req.tenantId || req.user.tenantId);

    // 8. Enviar correo visual de confirmación si el cliente proporcionó email
    let emailRes = { emailSent: false, simulated: false, mode: 'none', error: null };
    if (cleanCustomerEmail) {
      emailRes = await sendOrderConfirmationEmail(createdOrder, {
        baseUrl: resolveFrontendBaseUrl(req)
      });
    }

    // 9. Registrar el evento en AuditLog indicando quién, canal y monto
    await logAuditAction({
      userId: req.user.id,
      branchId: targetBranchId,
      action: 'REGISTER_EXTERNAL_SALE',
      details: `${registeredBy} envió a cocina Pedido #${createdOrder.orderNumber} — Canal: ${channelLabels[normalizedChannel]} — ${cleanCustomerName} — ${cleanPayment} — Total: $${totalAmount} CLP (${verifiedOrderItems.length} ítem(s))`
    });

    return res.status(201).json({
      message: shouldGoToKitchen
        ? `Pedido #${createdOrder.orderNumber} enviado a cocina (${channelLabels[normalizedChannel]}).`
        : `Venta registrada en el historial. Pedido #${createdOrder.orderNumber}.`,
      emailSent: Boolean(emailRes?.emailSent),
      emailSimulated: Boolean(emailRes?.simulated),
      emailMode: emailRes?.mode || 'none',
      emailError: emailRes?.error || null,
      order: createdOrder
    });
  } catch (err) {
    console.error('Error en createManualOrder:', err.message);
    return res.status(500).json({ error: 'Error al registrar la venta en Caja.' });
  }
}

/**
 * Helper compartido por createManualOrder (POST) y updateManualOrder (PUT):
 * valida la comanda contra la carta maestra y el stock local (BranchProduct),
 * recalculando precios y rollBreakdown estrictamente en servidor.
 * Retorna { verifiedOrderItems, subtotal } o { error }.
 */
async function verifyManualSaleItems(items, targetBranchId, branchCommune = 'la sucursal') {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'La venta está vacía. Agrega al menos un producto.' };
  }

  const productIds = [...new Set(items.map((i) => String(i.productId)))];
  const [dbProducts, dbBranchProducts] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: productIds } } }),
    prisma.branchProduct.findMany({
      where: { branchId: targetBranchId, productId: { in: productIds } }
    })
  ]);

  const bpMap = new Map();
  for (const bp of dbBranchProducts) {
    bpMap.set(bp.productId, bp);
  }

  const { catalogOptions } = await getStoreContent();
  let subtotal = 0;
  const verifiedOrderItems = [];

  for (const cartItem of items) {
    const qty = Math.max(1, Math.min(50, Math.round(Number(cartItem.quantity) || 1)));
    const dbProd = dbProducts.find((p) => p.id === String(cartItem.productId));
    const bp = bpMap.get(String(cartItem.productId)) || null;

    if (!dbProd) {
      return { error: 'Uno de los productos seleccionados ya no existe en la carta.' };
    }

    // Validar stock local en BranchProduct (isAvailable / isPaused)
    const isLocallyAvailable = bp ? bp.isAvailable && !bp.isPaused : true;
    if (dbProd.isAvailable !== true || !isLocallyAvailable) {
      return {
        error: `El producto "${dbProd.name}" se encuentra agotado en la sucursal de ${branchCommune}.`
      };
    }

    const {
      unitPrice,
      verifiedFillings,
      verifiedAddons,
      verifiedRollBreakdown,
      verifiedIncludedExtras,
      notes: itemNotes
    } = calculateServerItemPrice(dbProd, bp, cartItem, catalogOptions);
    subtotal += unitPrice * qty;

    verifiedOrderItems.push({
      productId: dbProd.id,
      productName: dbProd.name,
      unitPrice,
      quantity: qty,
      customizationsJson: {
        ...(verifiedRollBreakdown.length > 0 ? { rollBreakdown: verifiedRollBreakdown } : {}),
        ...(verifiedIncludedExtras.length > 0 ? { includedExtras: verifiedIncludedExtras } : {}),
        selectedFillings: verifiedFillings,
        selectedAddons: verifiedAddons,
        notes: itemNotes
      }
    });
  }

  return { verifiedOrderItems, subtotal };
}

// Canales que corresponden a ventas registradas manualmente (editables con PUT)
const EDITABLE_MANUAL_CHANNELS = ['PRESENCIAL', 'WHATSAPP', 'INSTAGRAM', 'TELEFONO', 'IN_STORE'];

/**
 * PUT /api/admin/orders/:id
 * Edita/corrige una venta registrada manualmente: reemplaza sus ítems (incluyendo rollBreakdown),
 * recalcula totales en servidor y actualiza canal, medio de pago, modalidad,
 * fecha de venta (soldAt), datos del cliente, dirección, notas y responsable del registro.
 */
async function updateManualOrder(req, res) {
  try {
    const { id } = req.params;
    const {
      items = [],
      channel = null,
      paymentMethod = null,
      deliveryType = null,
      deliveryFee = null,
      customerName = '',
      customerPhone = undefined,
      customerEmail = undefined,
      streetAndNumber = undefined,
      apartmentOrFloor = undefined,
      deliveryNotes = undefined,
      notes = '',
      soldAt = null,
      registeredByName = '',
      registeredByRut = ''
    } = req.body || {};

    // 1. Cargar la orden existente
    const existingOrder = await prisma.order.findUnique({
      where: { id },
      include: { items: true, branch: { select: PUBLIC_BRANCH_SELECT } }
    });

    if (!existingOrder) {
      return res.status(404).json({ error: 'La venta a editar no existe.' });
    }

    // 2. BRANCH_ADMIN solo puede editar ventas de su sucursal
    if (req.enforcedBranchId && existingOrder.branchId && existingOrder.branchId !== req.enforcedBranchId) {
      return res.status(403).json({
        error: 'No tienes permiso para editar ventas de otra sucursal.'
      });
    }

    // 3. Solo se editan ventas de canales manuales (no pedidos web con pasarela de pago)
    const currentChannel = existingOrder.channel || 'WEB';
    if (!EDITABLE_MANUAL_CHANNELS.includes(currentChannel)) {
      return res.status(400).json({
        error: 'Solo se pueden editar ventas registradas manualmente (Local, WhatsApp, Instagram o Teléfono).'
      });
    }

    if (!existingOrder.branchId) {
      return res.status(400).json({ error: 'La venta no tiene sucursal asociada y no puede editarse.' });
    }

    // 4. Validar y recalcular la nueva comanda en servidor
    const branchCommune = existingOrder.branch?.commune || 'la sucursal';
    const verified = await verifyManualSaleItems(items, existingOrder.branchId, branchCommune);
    if (verified.error) {
      return res.status(400).json({ error: verified.error });
    }
    const { verifiedOrderItems, subtotal } = verified;

    // 5. Normalizar campos actualizables
    const MANUAL_CHANNELS = ['PRESENCIAL', 'WHATSAPP', 'INSTAGRAM', 'TELEFONO'];
    const rawChannel = channel ? String(channel).toUpperCase().trim() : currentChannel;
    const cleanChannel = rawChannel === 'LOCAL' || rawChannel === 'IN_STORE' ? 'PRESENCIAL' : rawChannel;
    if (!MANUAL_CHANNELS.includes(cleanChannel)) {
      return res.status(400).json({
        error: 'Canal de compra inválido. Usa: LOCAL, WHATSAPP, INSTAGRAM o TELEFONO.'
      });
    }

    const MANUAL_PAYMENTS = ['EFECTIVO', 'DEBITO', 'CREDITO', 'TRANSFERENCIA', 'MERCADOPAGO'];
    const cleanPayment = paymentMethod
      ? String(paymentMethod).toUpperCase().trim()
      : existingOrder.paymentMethod;
    if (!MANUAL_PAYMENTS.includes(cleanPayment)) {
      return res.status(400).json({
        error: 'Medio de pago inválido. Usa: EFECTIVO, DEBITO, CREDITO o TRANSFERENCIA.'
      });
    }

    const cleanDeliveryType =
      deliveryType === 'DELIVERY' || deliveryType === 'PICKUP'
        ? deliveryType
        : existingOrder.deliveryType || 'PICKUP';

    let resolvedDeliveryFee = 0;
    if (cleanDeliveryType === 'DELIVERY') {
      if (deliveryFee !== null && deliveryFee !== undefined && !isNaN(Number(deliveryFee))) {
        resolvedDeliveryFee = Math.max(0, Math.round(Number(deliveryFee)));
      } else {
        resolvedDeliveryFee = Number(existingOrder.deliveryFee) > 0 ? Number(existingOrder.deliveryFee) : 1500;
      }
    }

    const prevSnap = existingOrder.addressSnapshotJson || {};
    const cleanCustomerName =
      String(customerName || prevSnap.customerName || '').trim().slice(0, 80) || 'Cliente Local';
    const cleanCustomerPhone =
      customerPhone !== undefined
        ? String(customerPhone || '').trim().slice(0, 30)
        : String(prevSnap.customerPhone || '');
    const rawEditEmail =
      customerEmail !== undefined
        ? String(customerEmail || '').trim().slice(0, 120)
        : String(prevSnap.customerEmail || '').trim();
    let cleanCustomerEmail = '';
    if (rawEditEmail) {
      const editEmailCheck = validateAndNormalizeEmail(rawEditEmail);
      if (!editEmailCheck.valid) {
        return res.status(400).json({
          error: editEmailCheck.reason || 'El correo electrónico del cliente no es válido.'
        });
      }
      cleanCustomerEmail = editEmailCheck.email;
    }
    const cleanStreet =
      streetAndNumber !== undefined
        ? String(streetAndNumber || '').trim().slice(0, 160)
        : String(prevSnap.streetAndNumber || '');
    const cleanApt =
      apartmentOrFloor !== undefined
        ? String(apartmentOrFloor || '').trim().slice(0, 80)
        : String(prevSnap.apartmentOrFloor || '');
    const cleanDeliveryNotes =
      deliveryNotes !== undefined
        ? String(deliveryNotes || '').trim().slice(0, 200)
        : String(prevSnap.deliveryNotes || '');
    const cleanNotes = String(notes || '').trim().slice(0, 250);
    const cleanRegisteredByName = String(registeredByName || '').trim().slice(0, 80) || null;
    const cleanRegisteredByRut = String(registeredByRut || '').trim().slice(0, 20) || null;

    if (cleanDeliveryType === 'DELIVERY' && !cleanStreet) {
      return res.status(400).json({
        error: 'Debes indicar la dirección de entrega cuando la modalidad es DELIVERY.'
      });
    }

    let soldAtDate = new Date(existingOrder.createdAt);
    if (soldAt) {
      const parsed = new Date(soldAt);
      if (!isNaN(parsed.getTime())) soldAtDate = parsed;
    }

    const discountTotal = 0;
    const totalAmount = Math.max(50, subtotal - discountTotal + resolvedDeliveryFee);

    const channelLabels = {
      PRESENCIAL: 'LOCAL',
      WHATSAPP: 'WHATSAPP',
      INSTAGRAM: 'INSTAGRAM',
      TELEFONO: 'TELEFONO'
    };

    const branchName =
      existingOrder.branch?.name || prevSnap.branchName || 'Sucursal';
    const branchAddress =
      existingOrder.branch?.address || '';
    const addressSnapshotJson = {
      ...prevSnap,
      label: channelLabels[cleanChannel] || 'LOCAL',
      streetAndNumber:
        cleanDeliveryType === 'DELIVERY'
          ? cleanStreet
          : `${branchName}${branchAddress ? ` (${branchAddress})` : ''}`,
      apartmentOrFloor: cleanDeliveryType === 'DELIVERY' ? cleanApt : '',
      deliveryNotes: cleanDeliveryType === 'DELIVERY' ? cleanDeliveryNotes : '',
      customerName: cleanCustomerName,
      customerPhone: cleanCustomerPhone,
      customerEmail: cleanCustomerEmail,
      customerDocument: prevSnap.customerDocument || ''
    };

    // 7. AUD-31: Reemplazar ítems y actualizar la orden en una única $transaction atómica
    const updatedOrder = await prisma.$transaction(async (tx) => {
      await tx.orderItem.deleteMany({ where: { orderId: id } });
      return tx.order.update({
        where: { id },
        data: {
          channel: cleanChannel,
          registeredByName: cleanRegisteredByName,
          registeredByRut: cleanRegisteredByRut,
          deliveryType: cleanDeliveryType,
          deliveryFee: resolvedDeliveryFee,
          addressSnapshotJson,
          subtotal,
          discountTotal,
          totalAmount,
          paymentMethod: cleanPayment,
          customerNotes: cleanNotes || null,
          createdAt: soldAtDate,
          paidAt: existingOrder.paidAt || soldAtDate,
          items: {
            create: verifiedOrderItems
          }
        },
        include: { items: true, branch: { select: PUBLIC_BRANCH_SELECT } }
      });
    });

    notifyManualOrderEvent('ORDER_UPDATED', updatedOrder, req.tenantId || req.user.tenantId);

    const editorEmail = req.user ? req.user.email || `${req.user.firstName || ''}`.trim() : 'admin';
    await logAuditAction({
      userId: req.user.id,
      branchId: existingOrder.branchId || null,
      action: 'UPDATE_MANUAL_ORDER',
      details: `${editorEmail} corrigió venta manual Pedido #${updatedOrder.orderNumber} — Canal: ${channelLabels[cleanChannel]} — ${cleanCustomerName} — ${cleanPayment} — Total: $${totalAmount} CLP (${verifiedOrderItems.length} ítem(s))`
    });

    return res.json({
      message: `Venta #${updatedOrder.orderNumber} actualizada correctamente.`,
      order: updatedOrder
    });
  } catch (err) {
    console.error('Error en updateManualOrder:', err.message);
    return res.status(500).json({ error: 'Error al actualizar la venta registrada.' });
  }
}

/**
 * GET /api/admin/email/diagnostics (Exclusivo SUPER_ADMIN)
 * Audita proveedor activo en .env y registros DNS SPF / DKIM / DMARC en vivo.
 */
async function getEmailSecurityDiagnostics(req, res) {
  try {
    const diagnostics = await runEmailDiagnostics();
    return res.json(diagnostics);
  } catch (err) {
    console.error('Error en getEmailSecurityDiagnostics:', err.message);
    return res.status(500).json({ error: 'Error consultando diagnóstico DNS y de correo.' });
  }
}

/**
 * POST /api/admin/email/test (Exclusivo SUPER_ADMIN)
 * Envía un correo visual de prueba ÚNICAMENTE al correo corporativo del SuperAdmin autenticado.
 */
async function sendTestEmailToAdmin(req, res) {
  try {
    const targetEmail = req.user?.email;
    if (!targetEmail) {
      return res.status(400).json({ error: 'Tu sesión no tiene un correo destino válido.' });
    }

    const result = await sendEmailDiagnosticTest(targetEmail, {
      baseUrl: resolveFrontendBaseUrl(req)
    });

    await logAuditAction({
      userId: req.user.id,
      branchId: null,
      action: 'TEST_EMAIL_DELIVERY',
      details: `${targetEmail} ejecutó prueba de entregabilidad de correo -> enviado=${Boolean(
        result.sent
      )} (${result.mode})`
    });

    return res.json({
      message: result.sent
        ? `Correo de prueba enviado a ${targetEmail} vía ${result.mode}.`
        : result.error || 'El correo no se pudo enviar realmente.',
      emailSent: Boolean(result.sent),
      emailSimulated: Boolean(result.simulated),
      emailMode: result.mode,
      emailError: result.error || null
    });
  } catch (err) {
    console.error('Error en sendTestEmailToAdmin:', err.message);
    return res.status(500).json({ error: 'Error ejecutando prueba de envío de correo.' });
  }
}

module.exports = {
  listInternalUsers,
  createInternalUser,
  resetInternalUserPassword,
  toggleInternalUserActive,
  getAnalyticsHistory,
  getOrderHistory,
  registerOrderIncident,
  createManualOrder,
  updateManualOrder,
  getEmailSecurityDiagnostics,
  sendTestEmailToAdmin
};
