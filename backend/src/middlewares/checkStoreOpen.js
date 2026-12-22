const { prisma } = require('../config/db');
const { getCurrentTenantId } = require('../config/tenantPrisma');
const { INITIAL_STORE_SETTINGS } = require('../config/seedData');

function getSantiagoCurrentTimeHHMM() {
  const formatter = new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = formatter.formatToParts(new Date());
  const rawHour = parts.find((p) => p.type === 'hour')?.value || '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

function isTimeWithinRange(currentHHMM, openHHMM, closeHHMM) {
  const toMinutes = (str) => {
    const [h, m] = String(str || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const curr = toMinutes(currentHHMM);
  const open = toMinutes(openHHMM);
  const close = toMinutes(closeHHMM);

  if (open === close) return true;
  if (open < close) {
    return curr >= open && curr <= close;
  }
  // Horario que cruza medianoche (ej: 12:00 a 00:30)
  return curr >= open || curr <= close;
}

async function getStoreSettingsData(tenantIdOverride = null) {
  const tenantId = tenantIdOverride || getCurrentTenantId();
  let settings = await prisma.tenantSettings.findFirst(
    tenantId ? { where: { tenantId } } : undefined
  );
  if (!settings && tenantId) {
    settings = await prisma.tenantSettings.create({
      data: {
        ...INITIAL_STORE_SETTINGS,
        tenantId
      }
    });
  }
  return settings || { ...INITIAL_STORE_SETTINGS };
}

async function evaluateStoreStatus() {
  const settings = await getStoreSettingsData();
  const currentSantiagoTime = getSantiagoCurrentTimeHHMM();
  const withinSchedule = isTimeWithinRange(currentSantiagoTime, settings.openTime, settings.closeTime);
  const isOpen = !settings.isManuallyPaused && withinSchedule;

  let reason = 'Tienda Abierta';
  if (settings.isManuallyPaused) {
    reason = 'Ventas pausadas temporalmente por alta demanda en cocina.';
  } else if (!withinSchedule) {
    reason = `Fuera de horario de atención (${settings.openTime} a ${settings.closeTime} hrs).`;
  }

  return {
    isOpen,
    isManuallyPaused: Boolean(settings.isManuallyPaused),
    withinSchedule,
    openTime: settings.openTime,
    closeTime: settings.closeTime,
    currentSantiagoTime,
    deliveryFixedPrice: Number(settings.deliveryFixedPrice ?? 1500),
    weatherSurchargeActive: Boolean(settings.weatherSurchargeActive),
    weatherSurchargeAmount: Number(settings.weatherSurchargeAmount ?? 500),
    junaebAcceptedText: settings.junaebAcceptedText,
    reason
  };
}

async function checkStoreOpen(req, res, next) {
  try {
    const status = await evaluateStoreStatus();
    if (!status.isOpen) {
      return res.status(403).json({
        error: `No podemos procesar pedidos en este momento: ${status.reason}`,
        storeStatus: status
      });
    }
    req.storeStatus = status;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getSantiagoCurrentTimeHHMM,
  evaluateStoreStatus,
  getStoreSettingsData,
  checkStoreOpen
};
