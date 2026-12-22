const crypto = require('crypto');
const { prisma, logAuditAction } = require('../config/db');
const { PUBLIC_BRANCH_SELECT } = require('../config/branchSelect');
const { USER_PUBLIC_SELECT } = require('../shared/security/userSelect');
const { sendLoyaltyRewardEmail } = require('../config/mailer');
const { resolveFrontendBaseUrl } = require('../config/urlUtils');
const { sanitizeTextField, createMarketingUnsubscribeToken } = require('../config/emailSecurity');

const SANTIAGO_TZ = 'America/Santiago';

function resolveBackendBaseUrl(req) {
  const envUrl = String(process.env.BACKEND_URL || '').trim().replace(/\/$/, '');
  if (envUrl && !envUrl.includes('tudominio.cl')) {
    return envUrl;
  }
  const host = req.get('host');
  if (host) {
    return `${req.protocol || 'http'}://${host}`.replace(/\/$/, '');
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

function getSantiagoTodayParts(referenceDate = new Date()) {
  const yyyyMmDd = new Intl.DateTimeFormat('en-CA', {
    timeZone: SANTIAGO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(referenceDate));
  const [year, month, day] = yyyyMmDd.split('-').map(Number);
  return {
    year,
    month,
    day,
    yyyyMmDd,
    monthKey: `${year}-${String(month).padStart(2, '0')}`
  };
}

function parseBirthDateParts(rawDate) {
  if (!rawDate) return null;
  const iso = new Date(rawDate).toISOString().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return {
    iso,
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3])
  };
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function resolveBirthdayInYear(year, month, day) {
  const safeDay = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return Date.UTC(year, month - 1, safeDay);
}

/**
 * Calcula los días relativos respecto al día actual en Santiago:
 * 0 = cumpleaños hoy, negativos = hace pocos días (-3..0), positivos = próximos días.
 */
function computeBirthdayProximity(birthMonth, birthDay, todayParts) {
  const todayUtc = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
  const thisYearUtc = resolveBirthdayInYear(todayParts.year, birthMonth, birthDay);
  const diffThisYear = Math.round((thisYearUtc - todayUtc) / (24 * 60 * 60 * 1000));

  if (diffThisYear >= -3) {
    return diffThisYear;
  }
  const nextYearUtc = resolveBirthdayInYear(todayParts.year + 1, birthMonth, birthDay);
  return Math.round((nextYearUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

function formatBirthdayShort(month, day) {
  const sample = new Date(Date.UTC(2024, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long'
  }).format(sample);
}

function formatCLP(amount) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0
  }).format(Number(amount || 0));
}

function buildLoyaltyWhatsappUrl(user, { couponCode, discountType, discountValue, expiresAt, grantType, branch }) {
  const cleanPhone = String(user?.phone || '').replace(/\D/g, '');
  if (cleanPhone.length < 8) return null;
  const waPhone = cleanPhone.startsWith('56') ? cleanPhone : `56${cleanPhone}`;
  const discountText =
    discountType === 'FIXED' ? `${formatCLP(discountValue)} de descuento` : `${discountValue}% de descuento`;
  const expiresText = expiresAt
    ? new Intl.DateTimeFormat('es-CL', {
        timeZone: SANTIAGO_TZ,
        day: 'numeric',
        month: 'long'
      }).format(new Date(expiresAt))
    : 'por tiempo limitado';
  const customerName = sanitizeTextField(user?.firstName || 'Cliente', 40);
  const commune = branch?.commune || 'RollsAndRolls';

  const msg =
    grantType === 'BIRTHDAY'
      ? `Hola ${customerName}, ¡feliz cumpleaños de parte de RollsAndRolls (${commune})! Como autorizaste beneficios en tu cuenta, te regalamos tu cupón personal *${couponCode}* (${discountText}), válido hasta el ${expiresText} en nuestra web.`
      : `Hola ${customerName}, gracias por preferirnos en RollsAndRolls (${commune}). Aprobamos para ti el cupón personal de cliente frecuente *${couponCode}* (${discountText}), válido hasta el ${expiresText} en nuestra web.`;

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
}

async function generateUniqueCouponCode(prefix) {
  const safePrefix = String(prefix || 'VIPROLLS').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  for (let i = 0; i < 8; i++) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
    const candidate = `${safePrefix}-${suffix}`;
    const existing = await prisma.coupon.findFirst({ where: { code: candidate } });
    if (!existing) return candidate;
  }
  return `${safePrefix}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

function getSantiagoMonthStartUtc(year, month) {
  const guessUtcMs = Date.UTC(year, month - 1, 1, 3, 0, 0);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SANTIAGO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(new Date(guessUtcMs));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  const h = get('hour') === 24 ? 0 : get('hour');
  const tzAsUtcMs = Date.UTC(get('year'), get('month') - 1, get('day'), h, get('minute'), get('second'));
  const targetAsUtcMs = Date.UTC(year, month - 1, 1, 0, 0, 0);
  return new Date(guessUtcMs + (targetAsUtcMs - tzAsUtcMs));
}

// GET /api/admin/loyalty/overview
async function getLoyaltyOverview(req, res) {
  try {
    const rawBranch = req.query?.branchId;
    const enforcedBranchId =
      req.enforcedBranchId ||
      (rawBranch && rawBranch !== 'ALL' ? String(rawBranch).trim() : null);

    const periodRaw = String(req.query?.period || '90d').toLowerCase().trim();
    const period = ['30d', '90d', 'all'].includes(periodRaw) ? periodRaw : '90d';
    const birthdayWindowDays = Math.max(7, Math.min(31, Number(req.query?.birthdayWindowDays) || 14));

    const today = getSantiagoTodayParts();
    const currentYearStr = String(today.year);
    const currentMonthKey = today.monthKey;

    const cutoffDate =
      period === '30d'
        ? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        : period === '90d'
        ? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
        : null;

    const candidateMonthsSet = new Set([today.month, (today.month % 12) + 1]);
    if (today.day <= 3) {
      candidateMonthsSet.add(today.month === 1 ? 12 : today.month - 1);
    }
    const candidateMonths = [...candidateMonthsSet];
    const grantScopeWhere = enforcedBranchId
      ? { OR: [{ branchId: enforcedBranchId }, { branchId: null }] }
      : {};
    const monthStartUtc = getSantiagoMonthStartUtc(today.year, today.month);

    const [
      totalActiveClients,
      totalClientsWithOptIn,
      branches,
      birthdayCandidateUsers,
      freqTopRows,
      freqTotalRows,
      recentGrantRows,
      birthdaysAlreadyGrantedThisYear,
      grantsThisMonth
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'CLIENT', isActive: true, deletedAt: null } }),
      prisma.user.count({
        where: { role: 'CLIENT', isActive: true, deletedAt: null, marketingOptIn: true }
      }),
      prisma.branch.findMany({ select: PUBLIC_BRANCH_SELECT, orderBy: { createdAt: 'asc' } }),
      prisma.$queryRaw`
        SELECT id, "firstName", "lastName", email, phone, "birthDate", "marketingOptIn", "marketingOptInAt"
        FROM "User"
        WHERE role = 'CLIENT'
          AND "isActive" = true
          AND "deletedAt" IS NULL
          AND "birthDate" IS NOT NULL
          AND EXTRACT(MONTH FROM ("birthDate" AT TIME ZONE 'UTC'))::int = ANY(${candidateMonths}::int[])
        ORDER BY "createdAt" DESC
        LIMIT 300`,
      prisma.$queryRaw`
        SELECT o."userId" AS user_id,
               COUNT(*)::int AS orders_count,
               COALESCE(SUM(o."totalAmount"), 0)::bigint AS total_spent,
               MAX(o."createdAt") AS last_order_at
        FROM "Order" o
        INNER JOIN "User" u ON u.id = o."userId"
        WHERE o."paymentStatus" = 'PAID'
          AND o."orderStatus" <> 'CANCELLED'
          AND o."userId" IS NOT NULL
          AND u.role = 'CLIENT'
          AND u."isActive" = true
          AND u."deletedAt" IS NULL
          AND (${cutoffDate}::timestamptz IS NULL OR o."createdAt" >= ${cutoffDate})
          AND (${enforcedBranchId}::text IS NULL OR o."branchId" = ${enforcedBranchId})
        GROUP BY o."userId"
        ORDER BY orders_count DESC, total_spent DESC
        LIMIT 50`,
      prisma.$queryRaw`
        SELECT COUNT(DISTINCT o."userId")::int AS cnt
        FROM "Order" o
        INNER JOIN "User" u ON u.id = o."userId"
        WHERE o."paymentStatus" = 'PAID'
          AND o."orderStatus" <> 'CANCELLED'
          AND o."userId" IS NOT NULL
          AND u.role = 'CLIENT'
          AND u."isActive" = true
          AND u."deletedAt" IS NULL
          AND (${cutoffDate}::timestamptz IS NULL OR o."createdAt" >= ${cutoffDate})
          AND (${enforcedBranchId}::text IS NULL OR o."branchId" = ${enforcedBranchId})`,
      prisma.loyaltyGrant.findMany({
        where: grantScopeWhere,
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          coupon: { select: { id: true, code: true, isActive: true } },
          branch: { select: PUBLIC_BRANCH_SELECT },
          approvedByAdmin: { select: { id: true, firstName: true, lastName: true, email: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 35
      }),
      prisma.loyaltyGrant.count({
        where: { grantType: 'BIRTHDAY', periodKey: currentYearStr }
      }),
      prisma.loyaltyGrant.count({
        where: {
          ...grantScopeWhere,
          createdAt: { gte: monthStartUtc }
        }
      })
    ]);

    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const bdIds = birthdayCandidateUsers.map((u) => u.id);
    const freqIds = freqTopRows.map((r) => r.user_id);
    const recentCouponIds = recentGrantRows.map((g) => g.couponId).filter(Boolean);

    const [bdOrderAggs, bdGrantsThisYear, freqUsers, freqBranchAggs, freqVipGrants, recentUserCoupons] =
      await Promise.all([
        bdIds.length > 0
          ? prisma.$queryRaw`
              SELECT "userId" AS user_id,
                     "branchId" AS branch_id,
                     COUNT(*)::int AS cnt,
                     COALESCE(SUM("totalAmount"), 0)::bigint AS total_spent,
                     MAX("createdAt") AS last_order_at
              FROM "Order"
              WHERE "paymentStatus" = 'PAID'
                AND "orderStatus" <> 'CANCELLED'
                AND "userId" = ANY(${bdIds}::text[])
              GROUP BY "userId", "branchId"`
          : [],
        bdIds.length > 0
          ? prisma.loyaltyGrant.findMany({
              where: { userId: { in: bdIds }, grantType: 'BIRTHDAY', periodKey: currentYearStr },
              select: {
                id: true,
                userId: true,
                couponCode: true,
                discountType: true,
                discountValue: true,
                createdAt: true
              }
            })
          : [],
        freqIds.length > 0
          ? prisma.user.findMany({
              where: { id: { in: freqIds } },
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                marketingOptIn: true
              }
            })
          : [],
        freqIds.length > 0 && !enforcedBranchId
          ? prisma.$queryRaw`
              SELECT "userId" AS user_id,
                     "branchId" AS branch_id,
                     COUNT(*)::int AS cnt
              FROM "Order"
              WHERE "paymentStatus" = 'PAID'
                AND "orderStatus" <> 'CANCELLED'
                AND "userId" = ANY(${freqIds}::text[])
                AND (${cutoffDate}::timestamptz IS NULL OR "createdAt" >= ${cutoffDate})
              GROUP BY "userId", "branchId"`
          : [],
        freqIds.length > 0
          ? prisma.loyaltyGrant.findMany({
              where: { userId: { in: freqIds }, grantType: 'FREQUENT_CUSTOMER' },
              select: { userId: true, periodKey: true, createdAt: true },
              orderBy: { createdAt: 'desc' }
            })
          : [],
        recentCouponIds.length > 0
          ? prisma.userCoupon.findMany({
              where: { couponId: { in: recentCouponIds }, isUsed: true },
              select: { userId: true, couponId: true }
            })
          : []
      ]);

    const bdStatsByUser = new Map();
    for (const row of bdOrderAggs) {
      const uid = row.user_id;
      if (!bdStatsByUser.has(uid)) {
        bdStatsByUser.set(uid, {
          ordersCount: 0,
          totalSpentCLP: 0,
          lastOrderAt: null,
          lastBranchId: null,
          branchCounts: new Map()
        });
      }
      const entry = bdStatsByUser.get(uid);
      const cnt = Number(row.cnt || 0);
      entry.ordersCount += cnt;
      entry.totalSpentCLP += Number(row.total_spent || 0);
      if (row.last_order_at && (!entry.lastOrderAt || new Date(row.last_order_at) > new Date(entry.lastOrderAt))) {
        entry.lastOrderAt = row.last_order_at;
        entry.lastBranchId = row.branch_id || entry.lastBranchId;
      }
      if (row.branch_id) {
        entry.branchCounts.set(row.branch_id, (entry.branchCounts.get(row.branch_id) || 0) + cnt);
      }
    }

    const bdGrantByUser = new Map(bdGrantsThisYear.map((g) => [g.userId, g]));
    const resolveTopBranch = (statsEntry) => {
      if (!statsEntry) return null;
      let topBranch = statsEntry.lastBranchId || null;
      let topCount = -1;
      for (const [bId, cnt] of statsEntry.branchCounts.entries()) {
        if (cnt > topCount) {
          topCount = cnt;
          topBranch = bId;
        }
      }
      return topBranch;
    };

    const birthdays = [];
    for (const client of birthdayCandidateUsers) {
      const parsedBd = parseBirthDateParts(client.birthDate);
      if (!parsedBd) continue;
      const daysUntil = computeBirthdayProximity(parsedBd.month, parsedBd.day, today);
      const isSameMonth = parsedBd.month === today.month;
      if (!((daysUntil >= -3 && daysUntil <= birthdayWindowDays) || isSameMonth)) continue;

      const allStat = bdStatsByUser.get(client.id);
      if (enforcedBranchId && (!allStat || !allStat.branchCounts.has(enforcedBranchId))) continue;

      const preferredBranchId = resolveTopBranch(allStat);
      const preferredBranch = preferredBranchId ? branchMap.get(preferredBranchId) : null;
      const thisYearGrant = bdGrantByUser.get(client.id) || null;

      birthdays.push({
        userId: client.id,
        fullName: `${client.firstName || ''} ${client.lastName || ''}`.trim() || 'Cliente',
        firstName: client.firstName || 'Cliente',
        email: client.email,
        phone: client.phone || '',
        birthDateIso: parsedBd.iso,
        birthdayLabel: formatBirthdayShort(parsedBd.month, parsedBd.day),
        isBirthdayToday: daysUntil === 0,
        daysUntilBirthday: daysUntil,
        marketingOptIn: Boolean(client.marketingOptIn),
        marketingOptInAt: client.marketingOptInAt || null,
        paidOrdersCount: allStat?.ordersCount || 0,
        totalSpentCLP: allStat?.totalSpentCLP || 0,
        lastOrderAt: allStat?.lastOrderAt || null,
        preferredBranchId,
        preferredBranchCommune: preferredBranch?.commune || 'Sin compra previa',
        alreadyGrantedThisYear: Boolean(thisYearGrant),
        thisYearGrant: thisYearGrant
          ? {
              id: thisYearGrant.id,
              couponCode: thisYearGrant.couponCode,
              discountType: thisYearGrant.discountType,
              discountValue: thisYearGrant.discountValue,
              createdAt: thisYearGrant.createdAt
            }
          : null
      });
    }

    birthdays.sort((a, b) => {
      if (a.isBirthdayToday !== b.isBirthdayToday) return a.isBirthdayToday ? -1 : 1;
      if (a.daysUntilBirthday !== b.daysUntilBirthday) return a.daysUntilBirthday - b.daysUntilBirthday;
      if (a.marketingOptIn !== b.marketingOptIn) return a.marketingOptIn ? -1 : 1;
      return b.paidOrdersCount - a.paidOrdersCount;
    });

    const freqUserMap = new Map(freqUsers.map((u) => [u.id, u]));
    const freqPrefBranchByUser = new Map();
    for (const row of freqBranchAggs) {
      const curr = freqPrefBranchByUser.get(row.user_id);
      const cnt = Number(row.cnt || 0);
      if (!curr || cnt > curr.cnt) {
        freqPrefBranchByUser.set(row.user_id, { branchId: row.branch_id, cnt });
      }
    }
    const vipGrantsByUser = new Map();
    for (const g of freqVipGrants) {
      if (!vipGrantsByUser.has(g.userId)) vipGrantsByUser.set(g.userId, []);
      vipGrantsByUser.get(g.userId).push(g);
    }

    const frequentCustomers = freqTopRows
      .map((row) => {
        const client = freqUserMap.get(row.user_id);
        if (!client) return null;
        const ordersCount = Number(row.orders_count || 0);
        const totalSpentCLP = Number(row.total_spent || 0);
        const prefId = enforcedBranchId || freqPrefBranchByUser.get(client.id)?.branchId || null;
        const prefBranch = prefId ? branchMap.get(prefId) : null;
        const vipGrants = vipGrantsByUser.get(client.id) || [];
        return {
          userId: client.id,
          fullName: `${client.firstName || ''} ${client.lastName || ''}`.trim() || 'Cliente',
          firstName: client.firstName || 'Cliente',
          email: client.email,
          phone: client.phone || '',
          marketingOptIn: Boolean(client.marketingOptIn),
          ordersCount,
          totalSpentCLP,
          avgTicketCLP: ordersCount > 0 ? Math.round(totalSpentCLP / ordersCount) : 0,
          lastOrderAt: row.last_order_at,
          preferredBranchId: prefId,
          preferredBranchCommune: prefBranch?.commune || 'Todas',
          recentGrantsCount: vipGrants.length,
          lastGrantAt: vipGrants[0]?.createdAt || null,
          grantedThisMonth: vipGrants.some((g) => g.periodKey === currentMonthKey)
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (b.ordersCount !== a.ordersCount) return b.ordersCount - a.ordersCount;
        if (b.totalSpentCLP !== a.totalSpentCLP) return b.totalSpentCLP - a.totalSpentCLP;
        return Number(b.marketingOptIn) - Number(a.marketingOptIn);
      });

    const couponUsageSet = new Set(recentUserCoupons.map((uc) => `${uc.userId}:${uc.couponId}`));
    const recentGrants = recentGrantRows.map((g) => {
      const recipient = g.user;
      const approver = g.approvedByAdmin;
      const branch = g.branch || (g.branchId ? branchMap.get(g.branchId) : null);
      return {
        id: g.id,
        userId: g.userId,
        recipientName: recipient
          ? `${recipient.firstName || ''} ${recipient.lastName || ''}`.trim()
          : 'Cliente eliminado',
        recipientEmail: recipient?.email || '',
        approvedByName: approver
          ? `${approver.firstName || ''} ${approver.lastName || ''}`.trim() || approver.email
          : 'Administración',
        branchId: g.branchId || null,
        branchCommune: branch?.commune || 'Global',
        grantType: g.grantType,
        periodKey: g.periodKey,
        couponCode: g.couponCode,
        discountType: g.discountType,
        discountValue: g.discountValue,
        expiresAt: g.expiresAt,
        adminNote: g.adminNote || '',
        emailSent: Boolean(g.emailSent),
        couponUsed: g.couponId ? couponUsageSet.has(`${g.userId}:${g.couponId}`) : false,
        couponActive: g.coupon ? Boolean(g.coupon.isActive) : false,
        createdAt: g.createdAt
      };
    });

    const optInRatePercent =
      totalActiveClients > 0 ? Math.round((totalClientsWithOptIn / totalActiveClients) * 100) : 0;

    return res.json({
      todaySantiago: today.yyyyMmDd,
      period,
      branchScope: enforcedBranchId || 'ALL',
      summary: {
        totalActiveClients,
        totalClientsWithOptIn,
        totalClientsWithoutOptIn: Math.max(0, totalActiveClients - totalClientsWithOptIn),
        optInRatePercent,
        birthdaysInWindowCount: birthdays.length,
        birthdaysEligibleWithOptIn: birthdays.filter(
          (b) => b.marketingOptIn && !b.alreadyGrantedThisYear
        ).length,
        birthdaysAlreadyGrantedThisYear,
        frequentCandidatesCount: Number(freqTotalRows[0]?.cnt || frequentCustomers.length),
        grantsThisMonth
      },
      birthdays,
      frequentCustomers,
      recentGrants
    });
  } catch (err) {
    console.error('Error en getLoyaltyOverview:', err.message);
    return res.status(500).json({ error: 'No se pudo cargar el módulo de fidelización.' });
  }
}

// POST /api/admin/loyalty/grant
async function approveLoyaltyGrant(req, res) {
  try {
    const {
      userId,
      grantType,
      discountType = 'PERCENT',
      discountValue,
      expiresInDays = 14,
      adminNote = '',
      sendEmail = true,
      branchId: bodyBranchId = null
    } = req.body || {};

    const cleanUserId = String(userId || '').trim();
    const cleanGrantType = String(grantType || '').toUpperCase().trim();
    if (!cleanUserId || !['BIRTHDAY', 'FREQUENT_CUSTOMER'].includes(cleanGrantType)) {
      return res.status(400).json({
        error: 'Debes indicar userId y un tipo de beneficio válido (BIRTHDAY o FREQUENT_CUSTOMER).'
      });
    }

    const cleanDiscountType = String(discountType).toUpperCase().trim() === 'FIXED' ? 'FIXED' : 'PERCENT';
    const rawValue = Number(discountValue);
    const cleanDiscountValue =
      cleanDiscountType === 'PERCENT'
        ? Math.max(5, Math.min(50, Math.round(rawValue || (cleanGrantType === 'BIRTHDAY' ? 20 : 15))))
        : Math.max(1000, Math.min(25000, Math.round(rawValue || 3000)));
    const cleanDays = Math.max(3, Math.min(60, Math.round(Number(expiresInDays) || 14)));
    const cleanAdminNote = sanitizeTextField(adminNote || '', 200);

    const today = getSantiagoTodayParts();
    const periodKey = cleanGrantType === 'BIRTHDAY' ? String(today.year) : today.monthKey;

    const targetUser = await prisma.user.findUnique({
      where: { id: cleanUserId },
      select: USER_PUBLIC_SELECT
    });

    if (!targetUser || targetUser.isActive === false || targetUser.deletedAt) {
      return res.status(404).json({ error: 'Cliente no encontrado o cuenta inactiva.' });
    }
    if (targetUser.role !== 'CLIENT') {
      return res.status(400).json({
        error: 'Los beneficios de fidelización solo pueden asignarse a cuentas de clientes.'
      });
    }

    if (targetUser.marketingOptIn !== true) {
      return res.status(403).json({
        error:
          'Bloqueado por Ley N° 21.719: este cliente no ha autorizado comunicaciones ni beneficios promocionales.',
        code: 'MARKETING_OPT_IN_REQUIRED'
      });
    }

    if (cleanGrantType === 'BIRTHDAY' && !targetUser.birthDate) {
      return res.status(400).json({
        error: 'El cliente aún no tiene fecha de cumpleaños registrada en su perfil.'
      });
    }

    if (cleanGrantType === 'BIRTHDAY') {
      const existingBirthdayGrant = await prisma.loyaltyGrant.findFirst({
        where: {
          userId: targetUser.id,
          grantType: 'BIRTHDAY',
          periodKey
        }
      });

      if (existingBirthdayGrant) {
        return res.status(409).json({
          error: `Este cliente ya recibió su cupón de cumpleaños en ${periodKey} (${existingBirthdayGrant.couponCode}).`
        });
      }
    }

    let targetBranchId =
      req.enforcedBranchId ||
      (bodyBranchId && bodyBranchId !== 'ALL' ? String(bodyBranchId).trim() : null);

    if (!targetBranchId) {
      const lastOrder = await prisma.order.findFirst({
        where: { userId: targetUser.id, paymentStatus: 'PAID', branchId: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { branchId: true }
      });
      targetBranchId = lastOrder?.branchId || null;
    }

    const branchObj = targetBranchId
      ? await prisma.branch.findUnique({
          where: { id: targetBranchId },
          select: PUBLIC_BRANCH_SELECT
        })
      : null;

    const codePrefix = cleanGrantType === 'BIRTHDAY' ? `CUMPLE-${today.year}` : 'VIPROLLS';
    const couponCode = await generateUniqueCouponCode(codePrefix);
    const expiresAt = new Date(Date.now() + cleanDays * 24 * 60 * 60 * 1000);
    const couponDescription =
      cleanGrantType === 'BIRTHDAY'
        ? `Regalo de cumpleaños ${today.year} aprobado por administración`
        : 'Beneficio exclusivo Cliente Frecuente RollsAndRolls';

    const { coupon: createdCoupon, grant: createdGrant } = await prisma.$transaction(async (tx) => {
      const coupon = await tx.coupon.create({
        data: {
          code: couponCode,
          description: couponDescription,
          discountType: cleanDiscountType,
          discountValue: cleanDiscountValue,
          assignedUserId: targetUser.id,
          isActive: true,
          expiresAt
        }
      });

      await tx.userCoupon.create({
        data: {
          userId: targetUser.id,
          couponId: coupon.id,
          isUsed: false
        }
      });

      const grant = await tx.loyaltyGrant.create({
        data: {
          userId: targetUser.id,
          approvedByAdminId: req.user.id,
          branchId: targetBranchId || null,
          grantType: cleanGrantType,
          periodKey,
          couponId: coupon.id,
          couponCode: coupon.code,
          discountType: cleanDiscountType,
          discountValue: cleanDiscountValue,
          expiresAt,
          adminNote: cleanAdminNote || null,
          emailSent: false
        }
      });

      return { coupon, grant };
    });

    await logAuditAction({
      userId: req.user.id,
      branchId: targetBranchId || null,
      action: 'APPROVE_LOYALTY_BENEFIT',
      details: `Beneficio ${cleanGrantType} aprobado para ${targetUser.email}: cupón ${couponCode} (${
        cleanDiscountType === 'PERCENT' ? `${cleanDiscountValue}%` : formatCLP(cleanDiscountValue)
      }, ${cleanDays} días).`
    });

    let emailRes = { emailSent: false, simulated: false, mode: 'skipped', error: null };
    if (sendEmail !== false) {
      const frontendUrl = resolveFrontendBaseUrl(req);
      const backendUrl = resolveBackendBaseUrl(req);
      const unsubscribeToken = createMarketingUnsubscribeToken(targetUser.id, targetUser.email);
      const unsubscribeUrl = `${backendUrl}/api/auth/unsubscribe-marketing?token=${encodeURIComponent(
        unsubscribeToken
      )}`;

      emailRes = await sendLoyaltyRewardEmail(targetUser, {
        baseUrl: frontendUrl,
        grantType: cleanGrantType,
        couponCode,
        discountType: cleanDiscountType,
        discountValue: cleanDiscountValue,
        expiresAt,
        adminNote: cleanAdminNote,
        branchName: branchObj?.name || 'RollsAndRolls',
        unsubscribeUrl
      });

      if (emailRes.emailSent) {
        await prisma.loyaltyGrant
          .update({ where: { id: createdGrant.id }, data: { emailSent: true } })
          .catch(() => {});
      }
    }

    const whatsappUrl = buildLoyaltyWhatsappUrl(targetUser, {
      couponCode,
      discountType: cleanDiscountType,
      discountValue: cleanDiscountValue,
      expiresAt,
      grantType: cleanGrantType,
      branch: branchObj
    });

    return res.status(201).json({
      message: emailRes.emailSent
        ? `Beneficio aprobado y enviado por correo a ${targetUser.email}. Cupón personal: ${couponCode}.`
        : `Beneficio aprobado. Cupón personal ${couponCode} ya asignado en el perfil del cliente.`,
      grant: createdGrant,
      coupon: createdCoupon,
      emailSent: Boolean(emailRes.emailSent),
      emailSimulated: Boolean(emailRes.simulated),
      emailMode: emailRes.mode || 'none',
      emailError: emailRes.error || null,
      whatsappUrl
    });
  } catch (err) {
    if (err && err.code === 'P2002') {
      return res.status(409).json({
        error: 'Este cliente ya recibió su cupón de cumpleaños para el período indicado.'
      });
    }
    console.error('Error en approveLoyaltyGrant:', err.message);
    return res.status(500).json({ error: 'No se pudo aprobar el beneficio de fidelización.' });
  }
}

module.exports = {
  getLoyaltyOverview,
  approveLoyaltyGrant
};
