const { prisma, logAuditAction } = require('../config/db');
const { COOKIE_NAME, getCookieOptions } = require('../middlewares/verifySession');
const { normalizeChileanRut, isValidChileanRut } = require('../services/dteService');
const { USER_PUBLIC_SELECT } = require('../shared/security/userSelect');
const { isInternalRole } = require('../modules/auth/rbac');

function normalizeChileanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('56') && digits.length >= 10 && digits.length <= 11) {
    return `+${digits}`;
  }
  if (digits.length === 8 || digits.length === 9) {
    return `+56${digits}`;
  }
  return String(raw || '').trim();
}

function formatChileanRutCanonical(raw) {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) return '';
  const [body, dv] = normalized.split('-');
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

// GET /api/users/profile
async function getProfile(req, res) {
  try {
    const userId = req.user.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...USER_PUBLIC_SELECT,
        addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] },
        userCoupons: {
          where: { isUsed: false },
          include: { coupon: true }
        }
      }
    });

    if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });

    const activeCoupons = (user.userCoupons || [])
      .filter(
        (uc) =>
          uc &&
          !uc.isUsed &&
          uc.coupon &&
          uc.coupon.isActive &&
          (!uc.coupon.expiresAt || new Date(uc.coupon.expiresAt) > new Date())
      )
      .map((uc) => ({
        ...uc.coupon,
        assignedUserId: uc.coupon.assignedUserId || null,
        isUsed: Boolean(uc.isUsed),
        redeemedAt: uc.redeemedAt
      }));

    const isAdminRole = isInternalRole(user.role);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        emailVerified: Boolean(user.emailVerified),
        firstName: user.firstName,
        lastName: user.lastName || '',
        phone: user.phone || '',
        rut: user.rut || '',
        gender: user.gender || '',
        birthDate: user.birthDate ? new Date(user.birthDate).toISOString().split('T')[0] : '',
        marketingOptIn: Boolean(user.marketingOptIn),
        marketingOptInAt: user.marketingOptInAt || null,
        marketingOptOutAt: user.marketingOptOutAt || null,
        privacyConsentVersion: user.privacyConsentVersion || null,
        role: user.role
      },
      addresses: user.addresses || [],
      coupons: activeCoupons,
      needsOnboarding: !isAdminRole && (!user.phone || (user.addresses || []).length === 0)
    });
  } catch (err) {
    console.error('Error en getProfile:', err.message);
    return res.status(500).json({ error: 'Error al cargar el perfil.' });
  }
}

// POST /api/users/onboarding
async function completeOnboarding(req, res) {
  try {
    const userId = req.user.id;
    const {
      firstName,
      lastName,
      phone,
      rut,
      streetAndNumber,
      apartmentOrFloor,
      label = 'Casa',
      deliveryNotes = '',
      lat = null,
      lng = null
    } = req.body || {};

    if (!firstName || !phone || !streetAndNumber) {
      return res.status(400).json({
        error: 'Por favor completa tu Nombre, Teléfono (+56 9...) y Dirección de entrega.'
      });
    }

    const normalizedPhone = normalizeChileanPhone(phone);
    let cleanRut = undefined;
    if (rut !== undefined) {
      const rawRut = String(rut || '').trim();
      if (!rawRut) {
        cleanRut = null;
      } else {
        if (!isValidChileanRut(rawRut)) {
          return res.status(400).json({
            error: 'El RUT ingresado no es válido (ej: 12.345.678-9).'
          });
        }
        cleanRut = formatChileanRutCanonical(rawRut);
      }
    }

    const parsedLat = lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
    const parsedLng = lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;

    // AUD-25 & AUD-31: actualización + cambio de dirección default en $transaction sin passwordHash
    const { updatedUser, newAddress } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          firstName: String(firstName).trim(),
          lastName: lastName ? String(lastName).trim() : undefined,
          phone: normalizedPhone,
          ...(cleanRut !== undefined ? { rut: cleanRut } : {})
        },
        select: USER_PUBLIC_SELECT
      });

      await tx.address.updateMany({
        where: { userId },
        data: { isDefault: false }
      });

      const address = await tx.address.create({
        data: {
          userId,
          label: String(label || 'Casa').trim(),
          streetAndNumber: String(streetAndNumber).trim(),
          apartmentOrFloor: apartmentOrFloor ? String(apartmentOrFloor).trim() : null,
          deliveryNotes: deliveryNotes ? String(deliveryNotes).trim() : null,
          lat: parsedLat,
          lng: parsedLng,
          isDefault: true
        }
      });

      return { updatedUser: user, newAddress: address };
    });

    return res.json({
      message: '¡Bienvenido! Tus datos y dirección han sido guardados.',
      user: updatedUser,
      address: newAddress
    });
  } catch (err) {
    console.error('Error en completeOnboarding:', err.message);
    return res.status(500).json({ error: 'No se pudo guardar el onboarding.' });
  }
}

// PUT /api/users/profile
async function updateProfile(req, res) {
  try {
    const userId = req.user.id;
    const { firstName, lastName, phone, rut, gender, birthDate, marketingOptIn } = req.body || {};

    if (!firstName || !phone) {
      return res.status(400).json({ error: 'Nombre y número de teléfono son obligatorios.' });
    }

    const normalizedPhone = normalizeChileanPhone(phone);
    let cleanRut = undefined;
    if (rut !== undefined) {
      const rawRut = String(rut || '').trim();
      if (!rawRut) {
        cleanRut = null;
      } else {
        if (!isValidChileanRut(rawRut)) {
          return res.status(400).json({
            error: 'El RUT ingresado no es válido (ej: 12.345.678-9).'
          });
        }
        cleanRut = formatChileanRutCanonical(rawRut);
      }
    }

    const parsedBirthDate = birthDate ? new Date(birthDate) : null;
    const hasMarketingPatch = typeof marketingOptIn === 'boolean';
    const now = new Date();

    const dataPatch = {
      firstName: String(firstName).trim(),
      lastName: lastName !== undefined ? String(lastName || '').trim() : undefined,
      phone: normalizedPhone,
      ...(cleanRut !== undefined ? { rut: cleanRut } : {}),
      gender: gender !== undefined ? String(gender || '').trim() : undefined,
      birthDate: parsedBirthDate && !isNaN(parsedBirthDate.getTime()) ? parsedBirthDate : null
    };
    if (hasMarketingPatch) {
      dataPatch.marketingOptIn = marketingOptIn;
      dataPatch.privacyConsentVersion = '2026-CL-21719';
      if (marketingOptIn) {
        dataPatch.marketingOptInAt = now;
      } else {
        dataPatch.marketingOptOutAt = now;
      }
    }

    // AUD-25: select público sin passwordHash
    const updated = await prisma.user.update({
      where: { id: userId },
      data: dataPatch,
      select: USER_PUBLIC_SELECT
    });

    return res.json({
      message: 'Perfil actualizado exitosamente.',
      user: updated
    });
  } catch (err) {
    console.error('Error en updateProfile:', err.message);
    return res.status(500).json({ error: 'Error al actualizar el perfil.' });
  }
}

// POST /api/users/addresses
async function addAddress(req, res) {
  try {
    const userId = req.user.id;
    const {
      label = 'Casa',
      streetAndNumber,
      apartmentOrFloor = '',
      deliveryNotes = '',
      lat = null,
      lng = null,
      isDefault = true
    } = req.body || {};

    if (!streetAndNumber) {
      return res.status(400).json({ error: 'La calle y número son obligatorios.' });
    }

    const parsedLat = lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
    const parsedLng = lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;

    // AUD-31: desmarcar dirección predeterminada previa + crear nueva en $transaction
    const created = await prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.address.updateMany({
          where: { userId },
          data: { isDefault: false }
        });
      }

      return tx.address.create({
        data: {
          userId,
          label: String(label || 'Casa').trim(),
          streetAndNumber: String(streetAndNumber).trim(),
          apartmentOrFloor: apartmentOrFloor ? String(apartmentOrFloor).trim() : null,
          deliveryNotes: deliveryNotes ? String(deliveryNotes).trim() : null,
          lat: parsedLat,
          lng: parsedLng,
          isDefault: Boolean(isDefault)
        }
      });
    });

    return res.status(201).json({
      message: 'Dirección agregada correctamente.',
      address: created
    });
  } catch (err) {
    console.error('Error en addAddress:', err.message);
    return res.status(500).json({ error: 'Error al guardar la dirección.' });
  }
}

// PATCH /api/users/addresses/:id/default
async function setDefaultAddress(req, res) {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const updated = await prisma.$transaction(async (tx) => {
      const addr = await tx.address.findFirst({ where: { id, userId } });
      if (!addr) return null;

      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
      return tx.address.update({ where: { id }, data: { isDefault: true } });
    });

    if (!updated) return res.status(404).json({ error: 'Dirección no encontrada.' });

    return res.json({ message: 'Dirección predeterminada actualizada.', address: updated });
  } catch (_err) {
    return res.status(500).json({ error: 'Error actualizando dirección predeterminada.' });
  }
}

// DELETE /api/users/addresses/:id
async function deleteAddress(req, res) {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const deleted = await prisma.$transaction(async (tx) => {
      const addr = await tx.address.findFirst({ where: { id, userId } });
      if (!addr) return null;

      await tx.address.delete({ where: { id } });

      if (addr.isDefault) {
        const nextAddr = await tx.address.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' }
        });
        if (nextAddr) {
          await tx.address.update({ where: { id: nextAddr.id }, data: { isDefault: true } });
        }
      }

      return addr;
    });

    if (!deleted) return res.status(404).json({ error: 'Dirección no encontrada.' });

    return res.json({ message: 'Dirección eliminada.' });
  } catch (_err) {
    return res.status(500).json({ error: 'Error eliminando dirección.' });
  }
}

// POST /api/users/coupons/redeem
async function redeemCoupon(req, res) {
  try {
    const userId = req.user.id;
    const rawCode = String(req.body?.code || '').toUpperCase().trim();

    if (!rawCode) {
      return res.status(400).json({ error: 'Ingresa un código promocional válido.' });
    }

    const coupon = await prisma.coupon.findFirst({ where: { code: rawCode } });
    if (!coupon || !coupon.isActive) {
      return res.status(404).json({ error: 'El cupón ingresado no existe o no está activo.' });
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      return res.status(400).json({ error: 'Este cupón ha expirado.' });
    }
    if (coupon.assignedUserId && coupon.assignedUserId !== userId) {
      return res.status(403).json({
        error: 'Este cupón es personal e intransferible y pertenece a otra cuenta.'
      });
    }

    // AUD-31: bloqueo por transacción + upsert idempotente evita 500 P2002 ante doble clic concurrente
    const txOutcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`redeem:${userId}:${coupon.id}`}))`;

      const existingUc = await tx.userCoupon.findUnique({
        where: { userId_couponId: { userId, couponId: coupon.id } }
      });

      if (existingUc && existingUc.isUsed) {
        return { alreadyUsed: true };
      }

      await tx.userCoupon.upsert({
        where: { userId_couponId: { userId, couponId: coupon.id } },
        update: {},
        create: { userId, couponId: coupon.id, isUsed: false }
      });

      return { alreadyUsed: false };
    });

    if (txOutcome.alreadyUsed) {
      return res.status(400).json({ error: 'Ya utilizaste este cupón en una compra anterior.' });
    }

    return res.json({
      message: `¡Cupón ${coupon.code} desbloqueado en tu cuenta!`,
      coupon: { ...coupon, assignedUserId: coupon.assignedUserId || null, isUsed: false }
    });
  } catch (err) {
    console.error('Error en redeemCoupon:', err.message);
    return res.status(500).json({ error: 'Error al canjear el cupón.' });
  }
}

function anonymizeOrderSnapshot(snap, nowIso) {
  const base = snap && typeof snap === 'object' ? { ...snap } : {};
  return {
    ...base,
    label: 'Cuenta eliminada',
    streetAndNumber: 'Dirección eliminada (Ley N° 21.719)',
    apartmentOrFloor: '',
    deliveryNotes: '',
    lat: null,
    lng: null,
    customerName: 'Cliente Anonimizado',
    customerPhone: '',
    customerEmail: '',
    customerDocument: '',
    anonymizedAt: nowIso
  };
}

// PATCH /api/users/privacy/marketing (Consentimiento libre y revocable Ley N° 21.719)
async function updateMarketingConsent(req, res) {
  try {
    const userId = req.user.id;
    if (typeof req.body?.marketingOptIn !== 'boolean') {
      return res.status(400).json({
        error: 'Debes indicar marketingOptIn como valor booleano (true o false).'
      });
    }

    const nextOptIn = req.body.marketingOptIn;
    const now = new Date();

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        marketingOptIn: nextOptIn,
        privacyConsentVersion: '2026-CL-21719',
        ...(nextOptIn ? { marketingOptInAt: now } : { marketingOptOutAt: now })
      },
      select: USER_PUBLIC_SELECT
    });

    await logAuditAction({
      userId,
      branchId: updatedUser?.branchId || null,
      action: 'UPDATE_MARKETING_CONSENT',
      details: nextOptIn
        ? 'Cliente otorgó consentimiento expreso para beneficios de cumpleaños y fidelización (Ley 21.719).'
        : 'Cliente revocó consentimiento para beneficios promocionales y fidelización (Ley 21.719).'
    });

    return res.json({
      message: nextOptIn
        ? 'Autorizaste recibir cupones de cumpleaños y beneficios exclusivos.'
        : 'Revocaste las comunicaciones y beneficios promocionales.',
      marketingOptIn: Boolean(updatedUser.marketingOptIn),
      marketingOptInAt: updatedUser.marketingOptInAt || null,
      marketingOptOutAt: updatedUser.marketingOptOutAt || null,
      privacyConsentVersion: updatedUser.privacyConsentVersion || '2026-CL-21719'
    });
  } catch (err) {
    console.error('Error en updateMarketingConsent:', err.message);
    return res.status(500).json({ error: 'No se pudo actualizar tu preferencia de privacidad.' });
  }
}

// GET /api/users/privacy/export (Derecho de Acceso y Portabilidad Ley N° 21.719)
async function exportUserPrivacyData(req, res) {
  try {
    const userId = req.user.id;

    const userRecord = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...USER_PUBLIC_SELECT,
        addresses: { orderBy: { createdAt: 'desc' } },
        userCoupons: { include: { coupon: true } },
        loyaltyGrants: { orderBy: { createdAt: 'desc' } },
        orders: {
          include: {
            items: true,
            branch: { select: { id: true, name: true, commune: true } }
          },
          orderBy: { createdAt: 'desc' }
        },
        supportTickets: { orderBy: { createdAt: 'desc' } }
      }
    });

    if (!userRecord) return res.status(404).json({ error: 'Usuario no encontrado.' });

    const addresses = userRecord.addresses || [];
    const coupons = (userRecord.userCoupons || []).map((uc) => ({
      code: uc.coupon?.code || '',
      description: uc.coupon?.description || '',
      discountType: uc.coupon?.discountType || '',
      discountValue: uc.coupon?.discountValue || 0,
      personal: Boolean(uc.coupon?.assignedUserId),
      isUsed: Boolean(uc.isUsed),
      redeemedAt: uc.redeemedAt,
      expiresAt: uc.coupon?.expiresAt || null
    }));
    const loyaltyGrants = (userRecord.loyaltyGrants || []).map((g) => ({
      id: g.id,
      grantType: g.grantType,
      periodKey: g.periodKey,
      couponCode: g.couponCode,
      discountType: g.discountType,
      discountValue: g.discountValue,
      expiresAt: g.expiresAt,
      createdAt: g.createdAt
    }));
    const orders = (userRecord.orders || []).map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      branch: o.branch?.commune || o.branch?.name || o.branchId || '',
      channel: o.channel,
      deliveryType: o.deliveryType,
      subtotal: o.subtotal,
      discountTotal: o.discountTotal,
      deliveryFee: o.deliveryFee,
      totalAmount: o.totalAmount,
      couponCode: o.couponCode,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      orderStatus: o.orderStatus,
      dteType: o.dteType,
      dteFolio: o.dteFolio,
      addressSnapshot: o.addressSnapshotJson,
      createdAt: o.createdAt,
      items: (o.items || []).map((it) => ({
        productName: it.productName,
        unitPrice: it.unitPrice,
        quantity: it.quantity,
        customizations: it.customizationsJson
      }))
    }));
    const supportTickets = (userRecord.supportTickets || []).map((t) => ({
      id: t.id,
      reason: t.reason,
      message: t.message,
      createdAt: t.createdAt
    }));

    await logAuditAction({
      userId,
      branchId: userRecord.branchId || null,
      action: 'ARSOP_DATA_EXPORT',
      details: 'Cliente descargó copia portable de sus datos personales (Ley N° 21.719).'
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      controller: 'RollsAndRolls',
      legalBasis: 'Ley N° 21.719 y Ley N° 19.628 (Derecho de Acceso y Portabilidad)',
      user: {
        id: userRecord.id,
        email: userRecord.email,
        emailVerified: Boolean(userRecord.emailVerified),
        emailVerifiedAt: userRecord.emailVerifiedAt || null,
        firstName: userRecord.firstName,
        lastName: userRecord.lastName || '',
        phone: userRecord.phone || '',
        rut: userRecord.rut || '',
        gender: userRecord.gender || '',
        birthDate: userRecord.birthDate ? new Date(userRecord.birthDate).toISOString().split('T')[0] : null,
        role: userRecord.role,
        createdAt: userRecord.createdAt
      },
      consents: {
        marketingOptIn: Boolean(userRecord.marketingOptIn),
        marketingOptInAt: userRecord.marketingOptInAt || null,
        marketingOptOutAt: userRecord.marketingOptOutAt || null,
        privacyConsentVersion: userRecord.privacyConsentVersion || null
      },
      addresses,
      coupons,
      loyaltyGrants,
      orders,
      supportTickets
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mis-datos-rollsandrolls.json"');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('Error en exportUserPrivacyData:', err.message);
    return res.status(500).json({ error: 'No se pudo generar la exportación de tus datos.' });
  }
}

// POST /api/users/privacy/delete-account (Derecho de Supresión y Anonimización Ley N° 21.719)
async function deleteUserAccount(req, res) {
  try {
    const userId = req.user.id;
    const confirmPhrase = String(req.body?.confirmPhrase || '').trim().toUpperCase();

    if (confirmPhrase !== 'ELIMINAR MI CUENTA') {
      return res.status(400).json({
        error: 'Para confirmar la eliminación irreversible, escribe exactamente: ELIMINAR MI CUENTA.'
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const anonymizedEmail = `deleted-${String(userId).slice(0, 8)}-${Date.now()}@anon.rollsandrolls.cl`;

    const targetUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        isActive: true,
        orders: { select: { id: true, addressSnapshotJson: true } }
      }
    });

    if (!targetUser || targetUser.isActive === false) {
      return res.status(404).json({ error: 'Cuenta no encontrada.' });
    }
    if (isInternalRole(targetUser.role)) {
      return res.status(403).json({
        error: 'Las cuentas administrativas corporativas deben gestionarse desde el panel de SuperAdmin.'
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.auditLog.create({
        data: {
          userId,
          branchId: null,
          action: 'ARSOP_ACCOUNT_DELETION',
          details: 'Titular ejerció derecho de supresión: PII anonimizada y sesión revocada (Ley N° 21.719).'
        }
      });
      await tx.address.deleteMany({ where: { userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });
      await tx.coupon.updateMany({ where: { assignedUserId: userId }, data: { isActive: false } });
      await tx.userCoupon.updateMany({ where: { userId }, data: { isUsed: true } });
      await tx.supportTicket.updateMany({
        where: { userId },
        data: {
          firstName: 'Cliente',
          lastName: 'Anonimizado',
          phone: '00000000',
          email: anonymizedEmail
        }
      });
      for (const ord of targetUser.orders || []) {
        await tx.order.update({
          where: { id: ord.id },
          data: {
            addressSnapshotJson: anonymizeOrderSnapshot(ord.addressSnapshotJson, nowIso)
          }
        });
      }
      await tx.user.update({
        where: { id: userId },
        data: {
          email: anonymizedEmail,
          googleId: null,
          passwordHash: null,
          firstName: 'Cuenta',
          lastName: 'Eliminada',
          phone: null,
          rut: null,
          gender: null,
          birthDate: null,
          marketingOptIn: false,
          marketingOptOutAt: now,
          privacyConsentVersion: '2026-CL-21719',
          isActive: false,
          tokenVersion: { increment: 1 },
          deletedAt: now
        }
      });
    });

    const opts = getCookieOptions();
    res.clearCookie(COOKIE_NAME, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: '/',
      ...(opts.domain ? { domain: opts.domain } : {})
    });

    return res.json({
      message: 'Tu cuenta y datos personales han sido suprimidos y anonimizados conforme a la Ley N° 21.719.'
    });
  } catch (err) {
    console.error('Error en deleteUserAccount:', err.message);
    return res.status(500).json({ error: 'No se pudo completar la supresión de la cuenta.' });
  }
}

module.exports = {
  getProfile,
  completeOnboarding,
  updateProfile,
  addAddress,
  setDefaultAddress,
  deleteAddress,
  redeemCoupon,
  updateMarketingConsent,
  exportUserPrivacyData,
  deleteUserAccount
};
