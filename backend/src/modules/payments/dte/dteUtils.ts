import type { ResolvedDteEmisorConfig } from '../../tenants';
import type { DteOrderInput } from './dte.types';

export function normalizeChileanRut(raw: unknown): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^0-9K]/g, '');
  if (cleaned.length < 2) return '';
  const body = cleaned.slice(0, -1).replace(/^0+/, '');
  const dv = cleaned.slice(-1);
  if (!body || !/^\d{6,9}$/.test(body)) return '';
  return `${body}-${dv}`;
}

export function isValidChileanRut(raw: unknown): boolean {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) return false;
  const [body, dv] = normalized.split('-');
  if (!body || !dv) return false;

  let sum = 0;
  let multiplier = 2;
  for (let i = body.length - 1; i >= 0; i -= 1) {
    sum += Number(body[i]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const remainder = 11 - (sum % 11);
  const expectedDv = remainder === 11 ? '0' : remainder === 10 ? 'K' : String(remainder);
  return dv === expectedDv;
}

export function validateAndNormalizeDteInput({
  dteType = 'BOLETA',
  billing = null
}: {
  dteType?: string;
  billing?: Record<string, unknown> | null;
} = {}):
  | { valid: true; dteType: 'BOLETA' | 'FACTURA'; dteBillingJson: Record<string, string> | null }
  | { valid: false; error: string } {
  const cleanType = String(dteType || 'BOLETA').toUpperCase() === 'FACTURA' ? 'FACTURA' : 'BOLETA';
  if (cleanType === 'BOLETA') {
    return { valid: true, dteType: 'BOLETA', dteBillingJson: null };
  }

  const b = billing && typeof billing === 'object' ? billing : {};
  const rut = normalizeChileanRut(b.rut);
  const razonSocial = String(b.razonSocial || '')
    .trim()
    .slice(0, 100);
  const giro = String(b.giro || '')
    .trim()
    .slice(0, 40);
  const direccion = String(b.direccion || '')
    .trim()
    .slice(0, 70);
  const comuna = String(b.comuna || '')
    .trim()
    .slice(0, 20);
  const contacto = String(b.contacto || '')
    .trim()
    .slice(0, 80);

  if (!rut || !isValidChileanRut(rut)) {
    return {
      valid: false,
      error: 'Para emitir Factura Electrónica debes ingresar un RUT de empresa válido (ej: 76.123.456-7).'
    };
  }
  if (razonSocial.length < 2) {
    return { valid: false, error: 'Para emitir Factura Electrónica debes ingresar la Razón Social.' };
  }
  if (giro.length < 3) {
    return { valid: false, error: 'Para emitir Factura Electrónica debes ingresar el Giro comercial.' };
  }
  if (direccion.length < 4) {
    return { valid: false, error: 'Para emitir Factura Electrónica debes ingresar la Dirección tributaria.' };
  }
  if (comuna.length < 2) {
    return { valid: false, error: 'Para emitir Factura Electrónica debes ingresar la Comuna tributaria.' };
  }

  return {
    valid: true,
    dteType: 'FACTURA',
    dteBillingJson: {
      rut,
      razonSocial,
      giro,
      direccion,
      comuna,
      contacto
    }
  };
}

export function getChileTodayIsoDate(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(new Date());
}

export function sanitizeSiiText(text: unknown, maxLen = 80): string {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function decodeArtifactToBuffer(raw: unknown, format: 'pdf' | 'xml'): Buffer | null {
  if (Buffer.isBuffer(raw)) {
    return raw.length > 0 ? raw : null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (format === 'xml' && trimmed.startsWith('<')) {
    return Buffer.from(trimmed, 'utf8');
  }
  const cleanB64 = trimmed.replace(/^data:[^;]+;base64,/i, '');
  const buf = Buffer.from(cleanB64, 'base64');
  return buf.length > 0 ? buf : null;
}

export function buildNormalizedSiiDocument(
  order: DteOrderInput,
  emisor: ResolvedDteEmisorConfig
): Record<string, unknown> {
  const isFactura = order.dteType === 'FACTURA';
  const fchEmis = getChileTodayIsoDate();
  const snap = (
    order.addressSnapshotJson && typeof order.addressSnapshotJson === 'object'
      ? order.addressSnapshotJson
      : {}
  ) as Record<string, unknown>;
  const billing = (
    order.dteBillingJson && typeof order.dteBillingJson === 'object' ? order.dteBillingJson : {}
  ) as Record<string, unknown>;
  const rawItems = Array.isArray(order.items) ? order.items : [];

  const deliveryFee = Math.max(0, Math.round(Number(order.deliveryFee || 0)));
  const discountTotal = Math.max(0, Math.round(Number(order.discountTotal || 0)));

  if (!isFactura) {
    const detalle: Array<Record<string, unknown>> = [];
    let lineNo = 1;
    let grossItemsSum = 0;

    for (const item of rawItems) {
      const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
      const unitGross = Math.max(1, Math.round(Number(item.unitPrice || 0)));
      const lineAmount = unitGross * qty;
      grossItemsSum += lineAmount;
      detalle.push({
        NroLinDet: lineNo++,
        NmbItem: sanitizeSiiText(item.productName || 'Producto', 80),
        QtyItem: qty,
        PrcItem: unitGross,
        MontoItem: lineAmount
      });
    }

    if (deliveryFee > 0) {
      grossItemsSum += deliveryFee;
      detalle.push({
        NroLinDet: lineNo++,
        NmbItem: 'SERVICIO DE DELIVERY',
        QtyItem: 1,
        PrcItem: deliveryFee,
        MontoItem: deliveryFee
      });
    }

    if (detalle.length === 0) {
      const fallbackTotal = Math.max(50, Math.round(Number(order.totalAmount || 50)));
      grossItemsSum = fallbackTotal;
      detalle.push({
        NroLinDet: 1,
        NmbItem: `PEDIDO #${order.orderNumber || ''}`.trim(),
        QtyItem: 1,
        PrcItem: fallbackTotal,
        MontoItem: fallbackTotal
      });
    }

    const effectiveDiscount = Math.min(discountTotal, Math.max(0, grossItemsSum - 1));
    const mntTotal = Math.max(1, grossItemsSum - effectiveDiscount);
    const mntNeto = Math.round(mntTotal / 1.19);
    const iva = mntTotal - mntNeto;

    const customerRut = isValidChileanRut(snap.customerDocument)
      ? normalizeChileanRut(snap.customerDocument)
      : '66666666-6';

    const dte: Record<string, unknown> = {
      Encabezado: {
        IdDoc: {
          TipoDTE: 39,
          Folio: 0,
          FchEmis: fchEmis,
          IndServicio: 3
        },
        Emisor: {
          RUTEmisor: emisor.rut,
          RznSocEmisor: emisor.rznSoc,
          GiroEmisor: emisor.giro,
          CdgSIISucur: emisor.cdgSIISucur,
          DirOrigen: emisor.dirOrigen,
          CmnaOrigen: emisor.cmnaOrigen
        },
        Receptor: {
          RUTRecep: customerRut,
          RznSocRecep: sanitizeSiiText(snap.customerName || 'Cliente Consumidor Final', 40)
        },
        Totales: {
          MntNeto: mntNeto,
          IVA: iva,
          MntTotal: mntTotal
        }
      },
      Detalle: detalle
    };

    if (effectiveDiscount > 0) {
      dte.DscRcgGlobal = [
        {
          NroLinDR: 1,
          TpoMov: 'D',
          GlosaDR: sanitizeSiiText(
            order.couponCode ? `Descuento cupón ${order.couponCode}` : 'Descuento promocional',
            45
          ),
          TpoValor: '$',
          ValorDR: effectiveDiscount
        }
      ];
    }

    return dte;
  }

  const detalle: Array<Record<string, unknown>> = [];
  let lineNo = 1;
  let netItemsSum = 0;

  for (const item of rawItems) {
    const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
    const unitNet = Math.max(1, Math.round(Number(item.unitPrice || 0) / 1.19));
    const lineAmount = unitNet * qty;
    netItemsSum += lineAmount;
    detalle.push({
      NroLinDet: lineNo++,
      NmbItem: sanitizeSiiText(item.productName || 'Producto', 80),
      QtyItem: qty,
      PrcItem: unitNet,
      MontoItem: lineAmount
    });
  }

  if (deliveryFee > 0) {
    const netDelivery = Math.max(1, Math.round(deliveryFee / 1.19));
    netItemsSum += netDelivery;
    detalle.push({
      NroLinDet: lineNo++,
      NmbItem: 'SERVICIO DE DELIVERY',
      QtyItem: 1,
      PrcItem: netDelivery,
      MontoItem: netDelivery
    });
  }

  if (detalle.length === 0) {
    const fallbackNet = Math.max(1, Math.round(Number(order.totalAmount || 119) / 1.19));
    netItemsSum = fallbackNet;
    detalle.push({
      NroLinDet: 1,
      NmbItem: `PEDIDO #${order.orderNumber || ''}`.trim(),
      QtyItem: 1,
      PrcItem: fallbackNet,
      MontoItem: fallbackNet
    });
  }

  const netDiscount = Math.min(Math.round(discountTotal / 1.19), Math.max(0, netItemsSum - 1));
  const mntNeto = Math.max(1, netItemsSum - netDiscount);
  const iva = Math.round(mntNeto * 0.19);
  const mntTotal = mntNeto + iva;

  const dte: Record<string, unknown> = {
    Encabezado: {
      IdDoc: {
        TipoDTE: 33,
        Folio: 0,
        FchEmis: fchEmis,
        TpoTranCompra: 1,
        TpoTranVenta: 1,
        FmaPago: 1
      },
      Emisor: {
        RUTEmisor: emisor.rut,
        RznSoc: emisor.rznSoc,
        GiroEmis: emisor.giro,
        Acteco: emisor.acteco,
        DirOrigen: emisor.dirOrigen,
        CmnaOrigen: emisor.cmnaOrigen,
        CdgSIISucur: emisor.cdgSIISucur
      },
      Receptor: {
        RUTRecep: normalizeChileanRut(billing.rut) || '76430498-5',
        RznSocRecep: sanitizeSiiText(billing.razonSocial || 'CLIENTE EMPRESA', 100),
        GiroRecep: sanitizeSiiText(billing.giro || 'COMERCIO', 40),
        Contacto: sanitizeSiiText(billing.contacto || snap.customerPhone || snap.customerEmail || '', 80),
        DirRecep: sanitizeSiiText(billing.direccion || snap.streetAndNumber || 'SANTIAGO', 70),
        CmnaRecep: sanitizeSiiText(billing.comuna || snap.commune || 'Santiago', 20)
      },
      Totales: {
        MntNeto: mntNeto,
        TasaIVA: '19',
        IVA: iva,
        MntTotal: mntTotal
      }
    },
    Detalle: detalle
  };

  if (netDiscount > 0) {
    dte.DscRcgGlobal = [
      {
        NroLinDR: 1,
        TpoMov: 'D',
        GlosaDR: sanitizeSiiText(
          order.couponCode ? `Descuento cupón ${order.couponCode}` : 'Descuento promocional',
          45
        ),
        TpoValor: '$',
        ValorDR: netDiscount
      }
    ];
  }

  return dte;
}
