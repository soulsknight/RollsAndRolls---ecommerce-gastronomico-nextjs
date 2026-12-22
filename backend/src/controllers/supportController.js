const { prisma } = require('../config/db');
const { PUBLIC_BRANCH_SELECT } = require('../config/branchSelect');
const { verifyTurnstileToken } = require('../config/turnstile');
const { validateAndNormalizeEmail, sanitizeTextField } = require('../config/emailSecurity');

// POST /api/support
async function createSupportTicket(req, res) {
  try {
    const {
      reason,
      branchId = null,
      firstName,
      lastName = '',
      phone,
      email,
      orderOrigin = 'Despacho',
      message,
      turnstileToken = '',
      'cf-turnstile-response': cfTurnstileResponse = ''
    } = req.body || {};

    if (!reason || !firstName || !phone || !email || !message) {
      return res.status(400).json({
        error: 'Por favor completa todos los campos obligatorios del formulario de contacto.'
      });
    }

    // AUD-26: verificación anti-bot Cloudflare Turnstile en formulario público de soporte
    const captchaCheck = await verifyTurnstileToken(turnstileToken || cfTurnstileResponse, req.ip);
    if (!captchaCheck.ok) {
      return res.status(400).json({
        error: captchaCheck.error || 'No se pudo validar la verificación de seguridad anti-bot.'
      });
    }

    const emailCheck = validateAndNormalizeEmail(String(email || ''));
    if (!emailCheck.valid) {
      return res.status(400).json({
        error: emailCheck.reason || 'El correo electrónico ingresado no es válido.'
      });
    }

    const cleanBranchId = branchId ? String(branchId).trim() : null;
    if (cleanBranchId) {
      const branchExists = await prisma.branch.findUnique({
        where: { id: cleanBranchId },
        select: { id: true }
      });
      if (!branchExists) {
        return res.status(400).json({ error: 'La sucursal seleccionada no existe.' });
      }
    }

    const ticket = await prisma.supportTicket.create({
      data: {
        userId: req.user ? req.user.id : null,
        reason: sanitizeTextField(reason, 120),
        branchId: cleanBranchId,
        firstName: sanitizeTextField(firstName, 80),
        lastName: sanitizeTextField(lastName || '', 80),
        phone: sanitizeTextField(phone, 40),
        email: emailCheck.email,
        orderOrigin: sanitizeTextField(orderOrigin || 'Despacho', 60),
        message: sanitizeTextField(message, 2000)
      }
    });

    return res.status(201).json({
      message: '¡Gracias por contactarnos! Hemos recibido tu solicitud y te responderemos a la brevedad.',
      ticket
    });
  } catch (err) {
    console.error('Error en createSupportTicket:', err.message);
    return res.status(500).json({ error: 'No se pudo enviar el formulario de soporte.' });
  }
}

// GET /api/support (Admin)
// H-05: Aislamiento multi-sucursal — BRANCH_ADMIN solo puede leer tickets de su propia sucursal
// AUD-19: paginación real (page/limit) + filtros reason/origin/q en servidor.
async function getSupportTickets(req, res) {
  try {
    const filterBranchId =
      req.enforcedBranchId ||
      (req.query.branchId && req.query.branchId !== 'ALL' ? String(req.query.branchId).trim() : null);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const reasonFilter = req.query.reason ? String(req.query.reason).trim() : '';
    const originFilter = req.query.origin ? String(req.query.origin).trim() : '';
    const q = req.query.q ? String(req.query.q).trim() : '';

    const whereClause = {
      ...(filterBranchId ? { branchId: filterBranchId } : {}),
      ...(reasonFilter ? { reason: reasonFilter } : {}),
      ...(originFilter ? { orderOrigin: originFilter } : {}),
      ...(q
        ? {
            OR: [
              { firstName: { contains: q, mode: 'insensitive' } },
              { lastName: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { reason: { contains: q, mode: 'insensitive' } },
              { orderOrigin: { contains: q, mode: 'insensitive' } },
              { message: { contains: q, mode: 'insensitive' } }
            ]
          }
        : {})
    };

    const [total, tickets] = await Promise.all([
      prisma.supportTicket.count({ where: whereClause }),
      prisma.supportTicket.findMany({
        where: whereClause,
        include: { branch: { select: PUBLIC_BRANCH_SELECT } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      })
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return res.json({
      enforcedBranchId: req.enforcedBranchId || null,
      selectedBranchId: filterBranchId || 'ALL',
      tickets,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page * limit < total
      }
    });
  } catch (_err) {
    return res.status(500).json({ error: 'Error obteniendo tickets de soporte.' });
  }
}

module.exports = {
  createSupportTicket,
  getSupportTickets
};
