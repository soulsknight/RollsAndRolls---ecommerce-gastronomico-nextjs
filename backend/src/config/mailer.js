const fs = require('fs');
const path = require('path');
const { Resend } = require('resend');
const nodemailer = require('nodemailer');
const { escapeHtml } = require('./urlUtils');
const { INITIAL_PRODUCTS, INITIAL_BRANCHES } = require('./seedData');
const { computeGuestToken } = require('./orderToken');
const {
  sanitizeEmailHeader,
  sanitizeTextField,
  sanitizeSafeUrl,
  validateAndNormalizeEmail
} = require('./emailSecurity');
const { getCurrentTenantId } = require('./tenantPrisma');
const { resolveEmailCredentials } = require('../modules/tenants/tenantIntegrations.service');

let customEmailDispatcher = null;

function setEmailDispatcherForTests(dispatcher) {
  customEmailDispatcher = typeof dispatcher === 'function' ? dispatcher : null;
}

const PRODUCT_BY_ID = new Map(INITIAL_PRODUCTS.map((p) => [p.id, p]));
const BRANCH_BY_ID = new Map(INITIAL_BRANCHES.map((b) => [b.id, b]));
const FRONTEND_ASSETS_ROOT = path.resolve(__dirname, '../../../frontend');

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function isPlaceholderConfigValue(val) {
  const lower = String(val || '').toLowerCase();
  return !lower || lower.startsWith('re_...') || lower.includes('tudominio.cl');
}

function formatCLP(amount) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0
  }).format(Number(amount || 0));
}

function getPublicBaseUrl(overrideBaseUrl = '') {
  const raw =
    overrideBaseUrl ||
    cleanEnv(process.env.FRONTEND_URL) ||
    cleanEnv(process.env.BACKEND_URL) ||
    `http://localhost:${process.env.PORT || 3000}`;
  return String(raw).replace(/\/$/, '');
}

function isLocalhostUrl(urlStr) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(urlStr || ''));
}

function getReplyToAddress(emailConfig = null) {
  const raw = sanitizeEmailHeader(cleanEnv(emailConfig?.replyTo), 180);
  const check = validateAndNormalizeEmail(raw);
  return check.valid ? check.email : 'contacto@rollsandrolls.cl';
}

function getPaymentMethodDisplayLabel(method) {
  const clean = String(method || '')
    .toUpperCase()
    .trim();
  const labels = {
    MERCADOPAGO: 'Mercado Pago',
    TRANSBANK: 'Webpay Plus (Transbank)',
    EFECTIVO: 'Efectivo',
    CASH: 'Efectivo',
    DEBITO: 'Tarjeta de Débito',
    DEBIT_CARD: 'Tarjeta de Débito',
    CREDITO: 'Tarjeta de Crédito',
    TRANSFERENCIA: 'Transferencia Bancaria',
    TRANSFER: 'Transferencia Bancaria'
  };
  return labels[clean] || sanitizeTextField(clean || 'Pago Online', 50);
}

function getEstimatedPreparationText(order) {
  const snap = order?.addressSnapshotJson || {};
  const isDelivery = order?.deliveryType === 'DELIVERY';
  if (isDelivery) {
    const routeMinutes = Number(snap.deliveryDurationMinutes);
    if (Number.isFinite(routeMinutes) && routeMinutes > 0) {
      const minTotal = Math.round(routeMinutes + 25);
      const maxTotal = Math.round(routeMinutes + 40);
      return `${minTotal} a ${maxTotal} minutos aprox. (cocina + ruta de ${Math.round(routeMinutes)} min)`;
    }
    return sanitizeTextField(
      cleanEnv(process.env.ORDER_PREP_ESTIMATE_DELIVERY) || '45 a 65 minutos aprox.',
      90
    );
  }
  return sanitizeTextField(cleanEnv(process.env.ORDER_PREP_ESTIMATE_PICKUP) || '30 a 45 minutos aprox.', 90);
}

function resolveBranchForOrder(order) {
  if (order?.branch && order.branch.address) return order.branch;
  if (order?.branchId && BRANCH_BY_ID.has(order.branchId)) {
    return BRANCH_BY_ID.get(order.branchId);
  }
  const snapCommune = String(order?.addressSnapshotJson?.branchCommune || '').toLowerCase();
  if (snapCommune) {
    const found = INITIAL_BRANCHES.find((b) => b.commune.toLowerCase() === snapCommune);
    if (found) return found;
  }
  return INITIAL_BRANCHES[0];
}

function resolveProductImagePath(item) {
  if (item?.product?.imageUrl) return item.product.imageUrl;
  if (item?.imageUrl) return item.imageUrl;
  const seeded = PRODUCT_BY_ID.get(String(item?.productId || ''));
  return seeded?.imageUrl || '/assets/products/p15.jpg';
}

function toAbsoluteAssetUrl(assetPath, baseUrl) {
  if (!assetPath) return '';
  if (/^https?:\/\//i.test(assetPath) || /^cid:/i.test(assetPath)) return assetPath;
  const cleanRel = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  return `${baseUrl}${cleanRel}`;
}

function getContentTypeByFilename(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function buildPreheaderHtml(preheaderText) {
  const safePreheader = sanitizeTextField(preheaderText, 180);
  if (!safePreheader) return '';
  return `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(
    safePreheader
  )}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>`;
}

/**
 * Agrupa el desglose roll-por-roll de un OrderItem en líneas legibles para correo, WhatsApp y tickets.
 */
function formatOrderItemRollSummary(customizationsJson) {
  const cust = customizationsJson && typeof customizationsJson === 'object' ? customizationsJson : {};
  const rollBreakdown = Array.isArray(cust.rollBreakdown) ? cust.rollBreakdown : [];
  const includedExtras = Array.isArray(cust.includedExtras) ? cust.includedExtras : [];
  const selectedFillings = Array.isArray(cust.selectedFillings) ? cust.selectedFillings : [];
  const selectedAddons = Array.isArray(cust.selectedAddons) ? cust.selectedAddons : [];

  const rollBlocks = [];
  if (rollBreakdown.length > 0) {
    const grouped = new Map();
    for (const r of rollBreakdown) {
      const key = r.groupId || r.shortLabel || r.groupLabel || 'ROLLS';
      if (!grouped.has(key)) {
        grouped.set(key, {
          groupLabel: sanitizeTextField(r.groupLabel || r.shortLabel || 'Rolls', 80),
          shortLabel: sanitizeTextField(r.shortLabel || r.groupLabel || 'ROLL', 50),
          rolls: []
        });
      }
      grouped.get(key).rolls.push(r);
    }

    for (const grp of grouped.values()) {
      const count = grp.rolls.length;
      const rollParts = grp.rolls.map((r, idx) => {
        const num = r.rollIndex || idx + 1;
        const wrap = sanitizeTextField(r.wrapping || '', 60);
        const prot = sanitizeTextField(r.protein || '', 60);
        let detail = '';
        if (wrap && prot) {
          const shortUp = String(grp.shortLabel || '').toUpperCase();
          const wrapRedundant =
            (shortUp.includes('CRUJIENTE') && /panko/i.test(wrap)) ||
            (shortUp === 'PALTA' && /^palta$/i.test(wrap)) ||
            (shortUp === 'QUESO' && /^queso/i.test(wrap));
          detail = wrapRedundant ? prot : `${wrap} + ${prot}`;
        } else {
          detail = prot || wrap || 'Estándar';
        }
        return count > 1 ? `${num}. ${detail}` : detail;
      });

      const prefix = `${count}x ${grp.shortLabel}`;
      rollBlocks.push({
        prefix,
        groupLabel: grp.groupLabel,
        detailText: rollParts.join(' | '),
        fullLine: `${prefix}: ${rollParts.join(' | ')}`
      });
    }
  }

  const includedLines = includedExtras
    .filter((ex) => ex && ex.name)
    .map((ex) =>
      ex.groupLabel
        ? `${sanitizeTextField(ex.groupLabel, 60)}: ${sanitizeTextField(ex.name, 80)}`
        : sanitizeTextField(ex.name, 80)
    );

  const legacyOrUpgradeFillings =
    rollBreakdown.length > 0
      ? selectedFillings
          .filter((f) => Number(f?.price) > 0)
          .map((f) => `${sanitizeTextField(f.name, 80)} (+${formatCLP(f.price)})`)
      : selectedFillings
          .map((f) =>
            Number(f?.price) > 0
              ? `${sanitizeTextField(f.name, 80)} (+${formatCLP(f.price)})`
              : sanitizeTextField(f?.name || '', 80)
          )
          .filter(Boolean);

  const addonCounts = new Map();
  for (const a of selectedAddons) {
    if (!a || !a.name) continue;
    const name = sanitizeTextField(a.name, 80);
    const key = `${a.id || name}::${Number(a.price) || 0}`;
    const prev = addonCounts.get(key) || { name, price: Number(a.price) || 0, qty: 0 };
    prev.qty += 1;
    addonCounts.set(key, prev);
  }
  const addonLines = [...addonCounts.values()].map((a) => {
    const qtyPrefix = a.qty > 1 ? `${a.qty}x ` : '';
    const totalAddon = a.price * a.qty;
    return totalAddon > 0 ? `${qtyPrefix}${a.name} (+${formatCLP(totalAddon)})` : `${qtyPrefix}${a.name}`;
  });

  return {
    rollBlocks,
    includedLines,
    legacyOrUpgradeFillings,
    addonLines,
    notes: sanitizeTextField(cust.notes || '', 250)
  };
}

function buildOrderTrackingUrl(baseUrl, orderId) {
  const cleanId = encodeURIComponent(String(orderId || ''));
  const token = encodeURIComponent(computeGuestToken(orderId));
  return sanitizeSafeUrl(`${baseUrl}/pedidos.html?orderId=${cleanId}&token=${token}`);
}

function buildSupportFooterBlockHtml({ baseUrl, branch, emailConfig = null }) {
  const replyTo = getReplyToAddress(emailConfig);
  const branchPhone = sanitizeTextField(branch?.phone || '+56984106281', 30);
  const branchWaDigits = String(branch?.whatsapp || '56984106281').replace(/\D/g, '');
  const contactUrl = sanitizeSafeUrl(`${baseUrl}/contacto.html`);
  const branchWaUrl = sanitizeSafeUrl(`https://wa.me/${branchWaDigits}`);

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background-color:#12151C;border:1px solid #262B36;border-radius:12px;">
      <tr>
        <td style="padding:16px 18px;">
          <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#FF6B2C;margin-bottom:8px;">
            Soporte y Atención al Cliente
          </div>
          <div style="font-size:13px;color:#CBD5E1;line-height:1.55;">
            ¿Necesitas corregir un dato o consultar por tu orden en <strong style="color:#FFFFFF;">${escapeHtml(
              sanitizeTextField(branch?.name || 'RollsAndRolls', 80)
            )}</strong>?<br />
            Teléfono / WhatsApp sucursal: <strong style="color:#FFFFFF;">${escapeHtml(branchPhone)}</strong>
            ${
              branchWaUrl
                ? ` · <a href="${escapeHtml(
                    branchWaUrl
                  )}" target="_blank" rel="noopener noreferrer" style="color:#FF8A57;text-decoration:underline;">Escribir por WhatsApp</a>`
                : ''
            }<br />
            Correo de contacto: <strong style="color:#FFFFFF;">${escapeHtml(replyTo)}</strong>
            ${
              contactUrl
                ? ` · <a href="${escapeHtml(
                    contactUrl
                  )}" target="_blank" rel="noopener noreferrer" style="color:#FF8A57;text-decoration:underline;">Centro de Contacto Web</a>`
                : ''
            }
          </div>
        </td>
      </tr>
    </table>
  `;
}

function buildOrderEmailLayoutHtml({
  order,
  baseUrl,
  assetResolver,
  preheaderText,
  statusBadgeText,
  statusBadgeColor = '#FF6B2C',
  headline,
  subheadline,
  statusCardTitle,
  statusCardLines = [],
  includeTaxBreakdown = false,
  ctaPrimaryLabel,
  ctaPrimaryUrl,
  ctaSecondaryLabel,
  ctaSecondaryUrl,
  emailConfig = null
}) {
  const snap = order.addressSnapshotJson || {};
  const branch = resolveBranchForOrder(order);
  const logoSrc = sanitizeSafeUrl(assetResolver('/assets/logo.png', 'logoBrand'));
  const firstItemImg =
    (order.items && order.items[0] && resolveProductImagePath(order.items[0])) || '/assets/products/p15.jpg';
  const bannerSrc = sanitizeSafeUrl(assetResolver(firstItemImg, 'bannerBrand'));

  const itemsRowsHtml = (order.items || [])
    .map((item, idx) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Number(item.unitPrice) || 0;
      const linePrice = formatCLP(unitPrice * qty);
      const unitPriceText = formatCLP(unitPrice);
      const imgPath = resolveProductImagePath(item);
      const thumbSrc = sanitizeSafeUrl(assetResolver(imgPath, `itemthumb${idx}`));
      const parsed = formatOrderItemRollSummary(item.customizationsJson);
      const productName = sanitizeTextField(item.productName || 'Producto', 100);

      const rollsHtml = parsed.rollBlocks
        .map(
          (rb) => `
            <div style="margin-top:5px;padding:6px 10px;background-color:#12151C;border-left:3px solid #FF6B2C;border-radius:6px;font-size:12px;line-height:1.45;color:#E2E8F0;">
              <strong style="color:#FF8A57;">${escapeHtml(rb.prefix)}:</strong> ${escapeHtml(rb.detailText)}
            </div>
          `
        )
        .join('');

      const incHtml =
        parsed.includedLines.length > 0
          ? `<div style="margin-top:4px;font-size:12px;color:#CBD5E1;"><strong style="color:#94A3B8;">Incluido:</strong> ${escapeHtml(
              parsed.includedLines.join(' · ')
            )}</div>`
          : '';

      const upgHtml =
        parsed.legacyOrUpgradeFillings.length > 0
          ? `<div style="margin-top:4px;font-size:12px;color:#CBD5E1;"><strong style="color:#94A3B8;">${
              parsed.rollBlocks.length > 0 ? 'Upgrades:' : 'Selección:'
            }</strong> ${escapeHtml(parsed.legacyOrUpgradeFillings.join(', '))}</div>`
          : '';

      const addonsHtml =
        parsed.addonLines.length > 0
          ? `<div style="margin-top:4px;font-size:12px;color:#CBD5E1;"><strong style="color:#94A3B8;">Agregados:</strong> ${escapeHtml(
              parsed.addonLines.join(', ')
            )}</div>`
          : '';

      const itemNoteHtml = parsed.notes
        ? `<div style="margin-top:5px;padding:4px 8px;background-color:rgba(255,107,44,0.14);border:1px solid rgba(255,107,44,0.4);border-radius:6px;font-size:12px;color:#FFB088;"><strong>Nota cocina:</strong> ${escapeHtml(
            parsed.notes
          )}</div>`
        : '';

      return `
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #262B36;vertical-align:top;width:68px;">
            <img src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(productName)}" width="56" height="56" style="width:56px;height:56px;border-radius:10px;object-fit:cover;display:block;background-color:#222733;border:1px solid #2E3442;" />
          </td>
          <td style="padding:14px 8px 14px 0;border-bottom:1px solid #262B36;vertical-align:top;color:#FFFFFF;">
            <div style="font-size:15px;font-weight:700;color:#FFFFFF;line-height:1.3;">
              ${qty}x ${escapeHtml(productName)}
            </div>
            <div style="font-size:12px;color:#94A3B8;margin-top:2px;">
              Precio unitario: ${escapeHtml(unitPriceText)}
            </div>
            ${rollsHtml}
            ${incHtml}
            ${upgHtml}
            ${addonsHtml}
            ${itemNoteHtml}
          </td>
          <td style="padding:14px 0;border-bottom:1px solid #262B36;vertical-align:top;text-align:right;white-space:nowrap;font-size:14px;font-weight:700;color:#FFFFFF;">
            ${escapeHtml(linePrice)}
          </td>
        </tr>
      `;
    })
    .join('');

  const generalNote = sanitizeTextField(order.customerNotes || snap.deliveryNotes || '', 250);
  const generalNoteHtml = generalNote
    ? `
      <div style="margin-top:16px;padding:12px 14px;background-color:#221A17;border:1px solid #FF6B2C;border-radius:10px;font-size:13px;color:#FFD3BE;">
        <strong style="color:#FF6B2C;text-transform:uppercase;font-size:11px;letter-spacing:0.05em;display:block;margin-bottom:3px;">Observación registrada en tu pedido</strong>
        ${escapeHtml(generalNote)}
      </div>
    `
    : '';

  const statusLinesHtml = statusCardLines
    .filter(Boolean)
    .map(
      (line) => `
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#CBD5E1;line-height:1.5;">
            <strong style="color:#94A3B8;">${escapeHtml(sanitizeTextField(line.label, 80))}:</strong>
            <span style="color:#FFFFFF;font-weight:${line.bold ? '700' : '500'};">${escapeHtml(
              sanitizeTextField(line.value, 200)
            )}</span>
          </td>
        </tr>
      `
    )
    .join('');

  const totalAmount = Math.max(0, Number(order.totalAmount) || 0);
  const netAmount = Math.round(totalAmount / 1.19);
  const ivaAmount = Math.max(0, totalAmount - netAmount);
  const safePrimaryUrl = sanitizeSafeUrl(ctaPrimaryUrl);
  const safeSecondaryUrl = sanitizeSafeUrl(ctaSecondaryUrl);
  const supportBlock = buildSupportFooterBlockHtml({ baseUrl, branch, emailConfig });

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(sanitizeTextField(headline, 120))} - RollsAndRolls</title>
</head>
<body style="margin:0;padding:0;background-color:#0F1115;color:#FFFFFF;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  ${buildPreheaderHtml(preheaderText)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0F1115;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:#181B22;border:1px solid #262B36;border-radius:18px;overflow:hidden;">
          <!-- Franja superior de marca -->
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-bottom:1px solid #262B36;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;width:54px;">
                    <img src="${escapeHtml(logoSrc)}" alt="RollsAndRolls" width="44" height="44" style="width:44px;height:44px;border-radius:10px;display:block;object-fit:cover;border:1px solid #FF6B2C;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:17px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;">
                      ROLLS <span style="color:#FF6B2C;">&amp; ROLLS</span>
                    </div>
                    <div style="font-size:12px;color:#94A3B8;margin-top:2px;">
                      Sucursal ${escapeHtml(sanitizeTextField(branch.commune || 'Chile', 60))} · Pedido #${escapeHtml(
                        order.orderNumber
                      )}
                    </div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${statusBadgeColor};color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;">
                      ${escapeHtml(sanitizeTextField(statusBadgeText, 40))}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Banner visual con imagen real del producto / restaurante -->
          <tr>
            <td style="padding:0;background-color:#0F1115;">
              <img src="${escapeHtml(bannerSrc)}" alt="RollsAndRolls Especialidades" width="620" height="190" style="width:100%;max-width:620px;height:190px;object-fit:cover;display:block;" />
            </td>
          </tr>

          <!-- Cuerpo principal -->
          <tr>
            <td style="padding:28px 24px;">
              <h1 style="margin:0 0 8px;font-size:23px;line-height:1.25;font-weight:800;color:#FFFFFF;">
                ${escapeHtml(sanitizeTextField(headline, 140))}
              </h1>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.55;color:#CBD5E1;">
                ${escapeHtml(sanitizeTextField(subheadline, 250))}
              </p>

              <!-- Tarjeta de estado y entrega -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#12151C;border:1px solid #2B3140;border-left:4px solid #FF6B2C;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#FF6B2C;margin-bottom:8px;">
                      ${escapeHtml(sanitizeTextField(statusCardTitle, 90))}
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${statusLinesHtml}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Detalle completo armado por el cliente -->
              <div style="font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#94A3B8;padding-bottom:8px;border-bottom:1px solid #262B36;">
                Resumen de productos
              </div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tbody>
                  ${itemsRowsHtml}
                </tbody>
              </table>

              ${generalNoteHtml}

              <!-- Resumen financiero completo (incluye IVA 19% Chile y método de pago) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background-color:#12151C;border:1px solid #262B36;border-radius:12px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding:3px 0;font-size:13px;color:#94A3B8;">Subtotal productos</td>
                        <td align="right" style="padding:3px 0;font-size:13px;color:#E2E8F0;font-weight:600;">${escapeHtml(
                          formatCLP(order.subtotal)
                        )}</td>
                      </tr>
                      ${
                        Number(order.discountTotal) > 0
                          ? `<tr>
                              <td style="padding:3px 0;font-size:13px;color:#10B981;">Descuento aplicado${
                                order.couponCode
                                  ? ` (${escapeHtml(sanitizeTextField(order.couponCode, 40))})`
                                  : ''
                              }</td>
                              <td align="right" style="padding:3px 0;font-size:13px;color:#10B981;font-weight:700;">-${escapeHtml(
                                formatCLP(order.discountTotal)
                              )}</td>
                            </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding:3px 0;font-size:13px;color:#94A3B8;">Costo de envío (${
                          order.deliveryType === 'DELIVERY' ? 'Delivery' : 'Retiro en local'
                        })</td>
                        <td align="right" style="padding:3px 0;font-size:13px;color:#E2E8F0;font-weight:600;">${
                          Number(order.deliveryFee) > 0
                            ? escapeHtml(formatCLP(order.deliveryFee))
                            : 'Gratis ($0)'
                        }</td>
                      </tr>
                      ${
                        includeTaxBreakdown
                          ? `<tr>
                              <td style="padding:3px 0;font-size:12px;color:#94A3B8;">Monto neto (sin IVA)</td>
                              <td align="right" style="padding:3px 0;font-size:12px;color:#CBD5E1;">${escapeHtml(
                                formatCLP(netAmount)
                              )}</td>
                            </tr>
                            <tr>
                              <td style="padding:3px 0;font-size:12px;color:#94A3B8;">IVA 19% incluido</td>
                              <td align="right" style="padding:3px 0;font-size:12px;color:#CBD5E1;">${escapeHtml(
                                formatCLP(ivaAmount)
                              )}</td>
                            </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding:3px 0;font-size:13px;color:#94A3B8;">Método de pago</td>
                        <td align="right" style="padding:3px 0;font-size:13px;color:#E2E8F0;font-weight:600;">${escapeHtml(
                          getPaymentMethodDisplayLabel(order.paymentMethod)
                        )}</td>
                      </tr>
                      <tr>
                        <td style="padding:10px 0 0;border-top:1px solid #262B36;font-size:16px;font-weight:800;color:#FFFFFF;">Total pagado</td>
                        <td align="right" style="padding:10px 0 0;border-top:1px solid #262B36;font-size:19px;font-weight:800;color:#FF6B2C;">${escapeHtml(
                          formatCLP(totalAmount)
                        )}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Botones CTA -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                <tr>
                  <td align="center">
                    ${
                      safePrimaryUrl
                        ? `<a href="${escapeHtml(
                            safePrimaryUrl
                          )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;background-color:#FF6B2C;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;margin:4px;">
                            ${escapeHtml(sanitizeTextField(ctaPrimaryLabel, 60))}
                          </a>`
                        : ''
                    }
                    ${
                      safeSecondaryUrl
                        ? `<a href="${escapeHtml(
                            safeSecondaryUrl
                          )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#1E2430;border:1px solid #333B4D;color:#E2E8F0;text-decoration:none;font-size:13px;font-weight:600;border-radius:10px;margin:4px;">
                            ${escapeHtml(sanitizeTextField(ctaSecondaryLabel, 60))}
                          </a>`
                        : ''
                    }
                  </td>
                </tr>
              </table>

              ${supportBlock}
            </td>
          </tr>

          <!-- Pie de correo limpio -->
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-top:1px solid #262B36;text-align:center;">
              <div style="font-size:12px;font-weight:700;color:#CBD5E1;">
                RollsAndRolls Chile · ${escapeHtml(sanitizeTextField(branch.commune || '', 60))}
              </div>
              <div style="font-size:11px;color:#94A3B8;margin-top:4px;">
                ${escapeHtml(sanitizeTextField(branch.address || '', 120))}${
                  branch.scheduleText ? ` · ${escapeHtml(sanitizeTextField(branch.scheduleText, 120))}` : ''
                }
              </div>
              <div style="font-size:11px;color:#64748B;margin-top:8px;">
                Por tu seguridad nunca incluimos contraseñas ni datos completos de tarjetas en nuestros correos.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function createAssetResolver(baseUrl, collectAttachments = false) {
  const attachments = [];
  const seenCids = new Map();

  const resolver = (assetPath, suggestedCid) => {
    if (!assetPath) return '';
    if (/^https?:\/\//i.test(assetPath)) return assetPath;
    const cleanRel = assetPath.startsWith('/') ? assetPath.slice(1) : assetPath;
    const diskPath = path.join(FRONTEND_ASSETS_ROOT, cleanRel);

    if (collectAttachments && isLocalhostUrl(baseUrl) && fs.existsSync(diskPath)) {
      if (seenCids.has(diskPath)) {
        return `cid:${seenCids.get(diskPath)}`;
      }
      const cid = `${suggestedCid}@rollsandrolls.cl`;
      seenCids.set(diskPath, cid);
      attachments.push({
        filename: path.basename(diskPath),
        path: diskPath,
        cid,
        contentType: getContentTypeByFilename(diskPath)
      });
      return `cid:${cid}`;
    }

    return toAbsoluteAssetUrl(assetPath, baseUrl);
  };

  return { resolver, attachments };
}

function resolveCustomerEmail(order) {
  const snap = order?.addressSnapshotJson || {};
  if (snap.customerEmail && String(snap.customerEmail).trim()) {
    return sanitizeEmailHeader(snap.customerEmail, 254).toLowerCase();
  }
  const ch = String(order?.channel || 'WEB').toUpperCase();
  if (ch === 'WEB' && order?.user?.email) {
    return sanitizeEmailHeader(order.user.email, 254).toLowerCase();
  }
  return '';
}

/**
 * Plantilla profesional de Bienvenida al registrarse en RollsAndRolls.
 * Incluye preencabezado, saludo y agradecimiento, incentivo (BIENVENIDOSUSHI 15% OFF),
 * verificación temporal opcional (30 min), expectativas y CTAs sin exponer datos sensibles.
 */
function buildWelcomeEmailHtml(user, options = {}) {
  const baseUrl = getPublicBaseUrl(options.baseUrl);
  const assetResolver =
    options.assetResolver ||
    (options.useCid ? createAssetResolver(baseUrl, true).resolver : (p) => toAbsoluteAssetUrl(p, baseUrl));

  const firstName = sanitizeTextField(user?.firstName || 'Cliente', 60);
  const logoSrc = sanitizeSafeUrl(assetResolver('/assets/logo.png', 'logoBrand'));
  const heroSrc = sanitizeSafeUrl(assetResolver('/assets/products/p15.jpg', 'welcomeHeroBrand'));
  const verificationUrl = sanitizeSafeUrl(options.verificationUrl || '');
  const ttlMinutes = Math.max(15, Math.min(60, Number(options.ttlMinutes) || 30));
  const isVerified = Boolean(options.isEmailVerified || user?.emailVerified);

  const menuUrl = sanitizeSafeUrl(`${baseUrl}/index.html`);
  const profileUrl = sanitizeSafeUrl(`${baseUrl}/perfil.html`);
  const contactUrl = sanitizeSafeUrl(`${baseUrl}/contacto.html`);
  const preheaderText =
    'Gracias por registrarte en RollsAndRolls. Tu cupón de 15% OFF BIENVENIDOSUSHI está listo para usar en cualquiera de nuestras sucursales.';

  const verificationBlockHtml = verificationUrl
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#1D1714;border:1px solid #FF6B2C;border-radius:12px;margin-bottom:22px;">
        <tr>
          <td style="padding:18px;">
            <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#FF8A57;margin-bottom:6px;">
              Paso de seguridad · Verifica tu correo electrónico
            </div>
            <div style="font-size:13px;color:#E2E8F0;line-height:1.55;margin-bottom:14px;">
              Confirma tu correo para recibir seguimiento automático de tus compras y activar todos los beneficios de tu perfil. Este enlace es de un solo uso y caduca en <strong>${ttlMinutes} minutos</strong>.
            </div>
            <a href="${escapeHtml(
              verificationUrl
            )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;background-color:#FF6B2C;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;border-radius:9px;">
              Confirmar mi correo electrónico
            </a>
          </td>
        </tr>
      </table>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bienvenido a RollsAndRolls</title>
</head>
<body style="margin:0;padding:0;background-color:#0F1115;color:#FFFFFF;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  ${buildPreheaderHtml(preheaderText)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0F1115;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:#181B22;border:1px solid #262B36;border-radius:18px;overflow:hidden;">
          <!-- Encabezado de marca -->
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-bottom:1px solid #262B36;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;width:54px;">
                    <img src="${escapeHtml(logoSrc)}" alt="RollsAndRolls" width="44" height="44" style="width:44px;height:44px;border-radius:10px;display:block;object-fit:cover;border:1px solid #FF6B2C;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:17px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;">
                      ROLLS <span style="color:#FF6B2C;">&amp; ROLLS</span>
                    </div>
                    <div style="font-size:12px;color:#94A3B8;margin-top:2px;">
                      Pudahuel, Santiago
                    </div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${
                      isVerified ? '#009B7A' : '#FF6B2C'
                    };color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;">
                      ${isVerified ? 'CUENTA ACTIVA' : 'BIENVENIDO'}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Banner superior -->
          <tr>
            <td style="padding:0;background-color:#0F1115;">
              <img src="${escapeHtml(heroSrc)}" alt="Especialidades RollsAndRolls" width="620" height="190" style="width:100%;max-width:620px;height:190px;object-fit:cover;display:block;" />
            </td>
          </tr>

          <!-- Contenido -->
          <tr>
            <td style="padding:28px 24px;">
              <!-- Saludo y agradecimiento -->
              <h1 style="margin:0 0 10px;font-size:24px;line-height:1.25;font-weight:800;color:#FFFFFF;">
                ¡Hola ${escapeHtml(firstName)}, gracias por sumarte a RollsAndRolls!
              </h1>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#CBD5E1;">
                Nos alegra darte la bienvenida a nuestra comunidad. Tu cuenta ya está creada y preparada para que armes tus promos roll por roll, guardes tus direcciones de entrega y hagas seguimiento en tiempo real.
              </p>

              ${verificationBlockHtml}

              <!-- Confirmación e incentivo -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#12151C;border:1px solid #2B3140;border-left:4px solid #FF6B2C;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td style="padding:18px;">
                    <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#FF6B2C;margin-bottom:6px;">
                      Regalo de bienvenida · 15% de descuento
                    </div>
                    <div style="font-size:14px;color:#FFFFFF;font-weight:700;margin-bottom:10px;">
                      Disfruta un 15% OFF en tu próximo pedido online en la carta completa.
                    </div>
                    <div style="display:inline-block;padding:8px 16px;background-color:#0F1115;border:1px dashed #FF6B2C;border-radius:8px;font-family:monospace;font-size:16px;font-weight:800;letter-spacing:0.08em;color:#FF8A57;">
                      BIENVENIDOSUSHI
                    </div>
                    <div style="font-size:12px;color:#94A3B8;margin-top:8px;">
                      Cupón cargado automáticamente en tu perfil y válido al pagar en Checkout.
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Expectativas -->
              <div style="font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#94A3B8;padding-bottom:8px;border-bottom:1px solid #262B36;margin-bottom:12px;">
                ¿Qué puedes esperar a partir de hoy?
              </div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                <tr>
                  <td style="padding:8px 0;vertical-align:top;width:36px;">
                    <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;border-radius:8px;background-color:#221A17;border:1px solid #FF6B2C;color:#FF8A57;font-size:12px;font-weight:800;">01</span>
                  </td>
                  <td style="padding:8px 0;font-size:13px;color:#CBD5E1;line-height:1.5;">
                    <strong style="color:#FFFFFF;">Armado Roll-por-Roll personalizado:</strong> elige envolturas, proteínas, salsas y repite tus pedidos favoritos en un clic.
                  </td>
                </tr>
                <tr>
                  <td style="padding:8px 0;vertical-align:top;width:36px;">
                    <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;border-radius:8px;background-color:#221A17;border:1px solid #FF6B2C;color:#FF8A57;font-size:12px;font-weight:800;">02</span>
                  </td>
                  <td style="padding:8px 0;font-size:13px;color:#CBD5E1;line-height:1.5;">
                    <strong style="color:#FFFFFF;">Avisos en vivo en cocina y retiro:</strong> te notificamos por correo y WhatsApp cuando tu pedido entra a preparación y cuando está listo o en reparto.
                  </td>
                </tr>
                <tr>
                  <td style="padding:8px 0;vertical-align:top;width:36px;">
                    <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;border-radius:8px;background-color:#221A17;border:1px solid #FF6B2C;color:#FF8A57;font-size:12px;font-weight:800;">03</span>
                  </td>
                  <td style="padding:8px 0;font-size:13px;color:#CBD5E1;line-height:1.5;">
                    <strong style="color:#FFFFFF;">Retiro y Delivery:</strong> atención directa con retiro en nuestro local o delivery calculado por distancia desde Pudahuel, Santiago.
                  </td>
                </tr>
              </table>

              <!-- CTAs -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(
                      menuUrl
                    )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;background-color:#FF6B2C;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;margin:4px;">
                      Explorar la Carta y Pedir
                    </a>
                    <a href="${escapeHtml(
                      profileUrl
                    )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#1E2430;border:1px solid #333B4D;color:#E2E8F0;text-decoration:none;font-size:13px;font-weight:600;border-radius:10px;margin:4px;">
                      Ver Mi Perfil y Cupones
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Pie seguro -->
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-top:1px solid #262B36;text-align:center;">
              <div style="font-size:12px;font-weight:700;color:#CBD5E1;">
                RollsAndRolls Chile · Atención al Cliente
              </div>
              <div style="font-size:11px;color:#94A3B8;margin-top:4px;">
                ¿Tienes dudas? Escríbenos a ${escapeHtml(getReplyToAddress(options.emailConfig))}${
                  contactUrl
                    ? ` o visita <a href="${escapeHtml(
                        contactUrl
                      )}" target="_blank" rel="noopener noreferrer" style="color:#FF8A57;text-decoration:underline;">Contacto Web</a>`
                    : ''
                }.
              </div>
              <div style="font-size:11px;color:#64748B;margin-top:8px;">
                Si no creaste esta cuenta, puedes ignorar este mensaje de forma segura. Nunca enviamos contraseñas por correo.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildOrderConfirmationHtml(order, options = {}) {
  const baseUrl = getPublicBaseUrl(options.baseUrl);
  const assetResolver =
    options.assetResolver ||
    (options.useCid ? createAssetResolver(baseUrl, true).resolver : (p) => toAbsoluteAssetUrl(p, baseUrl));
  const snap = order.addressSnapshotJson || {};
  const branch = resolveBranchForOrder(order);
  const isDelivery = order.deliveryType === 'DELIVERY';
  const customerName = sanitizeTextField(snap.customerName || order.user?.firstName || 'Cliente', 80);
  const estimatedTime = getEstimatedPreparationText(order);

  const trackingUrl = buildOrderTrackingUrl(baseUrl, order.id);
  const branchWa = String(branch.whatsapp || '56984106281').replace(/\D/g, '');
  const waHref = `https://wa.me/${branchWa}?text=${encodeURIComponent(
    `Hola RollsAndRolls (${branch.commune}), consulto por mi pedido confirmado #${order.orderNumber}.`
  )}`;

  const deliveryAddressDisplay = isDelivery
    ? `${sanitizeTextField(snap.streetAndNumber || '', 150)}${
        snap.apartmentOrFloor ? `, ${sanitizeTextField(snap.apartmentOrFloor, 80)}` : ''
      }`
    : `${sanitizeTextField(branch.name, 90)} — ${sanitizeTextField(branch.address, 120)}`;

  const statusLines = [
    { label: 'Número de pedido', value: `#${order.orderNumber}`, bold: true },
    {
      label: 'Pago confirmado',
      value: `${getPaymentMethodDisplayLabel(order.paymentMethod)} · PAGADO (${formatCLP(order.totalAmount)})`,
      bold: true
    },
    { label: 'Modalidad', value: isDelivery ? 'Delivery a domicilio' : 'Retiro en local', bold: true },
    {
      label: isDelivery ? 'Dirección de envío' : 'Dirección de retiro',
      value: deliveryAddressDisplay,
      bold: true
    },
    isDelivery && snap.deliveryNotes
      ? { label: 'Referencia motorista', value: sanitizeTextField(snap.deliveryNotes, 150) }
      : null,
    { label: 'Tiempo estimado', value: estimatedTime, bold: true },
    !isDelivery && branch.scheduleText
      ? { label: 'Horario sucursal', value: sanitizeTextField(branch.scheduleText, 120) }
      : null
  ];

  const preheaderText = `Pago recibido con éxito por ${formatCLP(order.totalAmount)}. Tu pedido #${order.orderNumber} de RollsAndRolls está en cocina (${estimatedTime}).`;

  return buildOrderEmailLayoutHtml({
    order,
    baseUrl,
    assetResolver,
    preheaderText,
    statusBadgeText: 'PAGO RECIBIDO · EN COCINA',
    statusBadgeColor: '#FF6B2C',
    headline: `¡Gracias por tu compra! Pedido #${order.orderNumber} confirmado`,
    subheadline: `Hola ${customerName}, confirmamos que tu pago fue recibido con éxito en RollsAndRolls (${branch.commune}). Tu comanda ya ingresó a cocina y se está preparando al momento.`,
    statusCardTitle: 'Datos de entrega y tiempo estimado',
    statusCardLines: statusLines,
    includeTaxBreakdown: true,
    ctaPrimaryLabel: 'Ver estado de mi pedido',
    ctaPrimaryUrl: trackingUrl,
    ctaSecondaryLabel: 'WhatsApp Sucursal',
    ctaSecondaryUrl: waHref,
    emailConfig: options.emailConfig || null
  });
}

function buildOrderStatusUpdateHtml(order, statusType = 'READY', options = {}) {
  const baseUrl = getPublicBaseUrl(options.baseUrl);
  const assetResolver =
    options.assetResolver ||
    (options.useCid ? createAssetResolver(baseUrl, true).resolver : (p) => toAbsoluteAssetUrl(p, baseUrl));
  const snap = order.addressSnapshotJson || {};
  const branch = resolveBranchForOrder(order);
  const customerName = sanitizeTextField(snap.customerName || order.user?.firstName || 'Cliente', 80);
  const normalizedStatus =
    statusType === 'ON_WAY' || (statusType !== 'READY' && order.deliveryType === 'DELIVERY')
      ? 'ON_WAY'
      : 'READY';

  const trackingUrl = buildOrderTrackingUrl(baseUrl, order.id);
  const branchWa = String(branch.whatsapp || '56984106281').replace(/\D/g, '');
  const waHref = `https://wa.me/${branchWa}?text=${encodeURIComponent(
    `Hola RollsAndRolls (${branch.commune}), escribo por mi pedido #${order.orderNumber}.`
  )}`;

  if (normalizedStatus === 'ON_WAY') {
    const destAddress = `${sanitizeTextField(snap.streetAndNumber || 'Dirección registrada', 150)}${
      snap.apartmentOrFloor ? `, ${sanitizeTextField(snap.apartmentOrFloor, 80)}` : ''
    }`.trim();

    return buildOrderEmailLayoutHtml({
      order,
      baseUrl,
      assetResolver,
      preheaderText: `Tu pedido #${order.orderNumber} de RollsAndRolls ya salió en camino hacia ${destAddress}.`,
      statusBadgeText: 'EN CAMINO',
      statusBadgeColor: '#FF6B2C',
      headline: `Tu pedido #${order.orderNumber} va en camino`,
      subheadline: `Hola ${customerName}, tu pedido ya salió de nuestra cocina en ${branch.commune} y nuestro motorista se dirige hacia tu dirección. Por favor mantente atento a tu teléfono.`,
      statusCardTitle: 'Despacho en ruta a domicilio',
      statusCardLines: [
        { label: 'Pedido', value: `#${order.orderNumber}`, bold: true },
        { label: 'Dirección de destino', value: destAddress, bold: true },
        snap.deliveryNotes ? { label: 'Referencia de entrega', value: snap.deliveryNotes } : null,
        { label: 'Sucursal de origen', value: `${branch.name} (${branch.commune})` }
      ],
      includeTaxBreakdown: false,
      ctaPrimaryLabel: 'Ver seguimiento del pedido',
      ctaPrimaryUrl: trackingUrl,
      ctaSecondaryLabel: 'Contactar local por WhatsApp',
      ctaSecondaryUrl: waHref,
      emailConfig: options.emailConfig || null
    });
  }

  return buildOrderEmailLayoutHtml({
    order,
    baseUrl,
    assetResolver,
    preheaderText: `Tu pedido #${order.orderNumber} ya está listo para retirar en ${branch.name} (${branch.address}).`,
    statusBadgeText: 'LISTO PARA RETIRO',
    statusBadgeColor: '#009B7A',
    headline: `Tu pedido #${order.orderNumber} está listo para retirar`,
    subheadline: `Hola ${customerName}, terminamos de preparar tu pedido en ${branch.name}. Te esperamos en mesón indicando el número #${order.orderNumber}.`,
    statusCardTitle: 'Instrucciones de retiro en local',
    statusCardLines: [
      { label: 'Número de retiro', value: `#${order.orderNumber} (indicar en mesón)`, bold: true },
      { label: 'Sucursal', value: branch.name, bold: true },
      { label: 'Dirección exacta', value: branch.address, bold: true },
      branch.scheduleText ? { label: 'Horario de atención', value: branch.scheduleText } : null
    ],
    includeTaxBreakdown: false,
    ctaPrimaryLabel: 'Ver comprobante y estado',
    ctaPrimaryUrl: trackingUrl,
    ctaSecondaryLabel: 'WhatsApp Sucursal',
    ctaSecondaryUrl: waHref,
    emailConfig: options.emailConfig || null
  });
}

function resolveSenderHeaderForResend(emailConfig = null) {
  const configuredFrom = sanitizeEmailHeader(cleanEnv(emailConfig?.emailFrom), 180);
  const rawEmail = (configuredFrom.match(/<([^>]+)>/)?.[1] || configuredFrom).trim();
  const check = validateAndNormalizeEmail(rawEmail);
  if (!isPlaceholderConfigValue(configuredFrom) && check.valid) {
    return configuredFrom;
  }
  if (configuredFrom && isPlaceholderConfigValue(configuredFrom)) {
    console.warn(
      '[EMAIL WARN] EMAIL_FROM contiene un dominio de ejemplo (tudominio.cl). Usando onboarding@resend.dev temporalmente para Resend.'
    );
  }
  return 'RollsAndRolls <onboarding@resend.dev>';
}

function createSmtpTransporter(emailConfig = null) {
  const smtpHost = cleanEnv(emailConfig?.smtpHost);
  const smtpPort = Number(emailConfig?.smtpPort) || (smtpHost ? 587 : 465);
  const smtpSecure = typeof emailConfig?.smtpSecure === 'boolean' ? emailConfig.smtpSecure : smtpPort === 465;
  const smtpUser = cleanEnv(emailConfig?.smtpUser);
  const smtpPass = cleanEnv(emailConfig?.smtpPass);

  if (smtpHost) {
    return nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: {
        user: smtpUser,
        pass: smtpPass
      }
    });
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: smtpUser,
      pass: smtpPass
    }
  });
}

function resolveSenderHeaderForSmtp(smtpUser, emailConfig = null) {
  const configuredFrom = sanitizeEmailHeader(cleanEnv(emailConfig?.emailFrom), 180);
  const rawFromEmail = (configuredFrom.match(/<([^>]+)>/)?.[1] || configuredFrom).trim().toLowerCase();
  const smtpClean = sanitizeEmailHeader(smtpUser, 180).toLowerCase();
  const smtpHost = cleanEnv(emailConfig?.smtpHost);

  // En Gmail sin dominio propio personalizado, el From debe coincidir con SMTP_USER para cumplir SPF/DMARC
  if (
    !smtpHost &&
    (!configuredFrom || isPlaceholderConfigValue(configuredFrom) || rawFromEmail !== smtpClean)
  ) {
    return `RollsAndRolls <${smtpClean}>`;
  }

  if (configuredFrom && !isPlaceholderConfigValue(configuredFrom)) {
    return configuredFrom;
  }
  return `RollsAndRolls <${smtpClean}>`;
}

async function dispatchHtmlEmail({
  toEmail,
  subject,
  buildFn,
  logContext,
  tenantId = null,
  branchId = null
}) {
  const recipientCheck = validateAndNormalizeEmail(String(toEmail || ''));
  if (!recipientCheck.valid) {
    console.log(`[EMAIL] ${logContext}: destinatario ausente o inválido, se omite envío.`);
    return {
      sent: false,
      simulated: false,
      mode: 'invalid_recipient',
      error: recipientCheck.reason || 'Correo de destinatario inválido.'
    };
  }

  const activeTenantId = tenantId || getCurrentTenantId() || null;
  const emailConfig = activeTenantId ? await resolveEmailCredentials(activeTenantId, branchId) : null;

  const cleanTo = recipientCheck.email;
  const cleanSubject = sanitizeEmailHeader(subject, 180);
  const replyTo = getReplyToAddress(emailConfig);
  const baseUrl = getPublicBaseUrl();

  if (customEmailDispatcher) {
    const { resolver } = createAssetResolver(baseUrl, false);
    const html = buildFn({ baseUrl, assetResolver: resolver, emailConfig });
    const intercepted = await customEmailDispatcher({
      tenantId: activeTenantId,
      branchId: branchId || null,
      toEmail: cleanTo,
      subject: cleanSubject,
      replyTo,
      emailConfig,
      html,
      logContext
    });
    if (intercepted && typeof intercepted === 'object') {
      return intercepted;
    }
    return {
      sent: Boolean(emailConfig?.resendApiKey || (emailConfig?.smtpUser && emailConfig?.smtpPass)),
      simulated: !emailConfig,
      mode: emailConfig?.resendApiKey
        ? 'resend'
        : emailConfig?.smtpUser && emailConfig?.smtpPass
          ? 'smtp'
          : 'simulated'
    };
  }

  let lastProviderError = '';

  // 1. Resend (SDK oficial v4 — resuelto por tenantId desde TenantIntegration)
  const resendKey = cleanEnv(emailConfig?.resendApiKey);
  if (
    emailConfig &&
    emailConfig.transport !== 'smtp' &&
    resendKey &&
    !isPlaceholderConfigValue(resendKey) &&
    resendKey.length > 10
  ) {
    try {
      const { resolver, attachments } = createAssetResolver(baseUrl, true);
      const html = buildFn({ baseUrl, assetResolver: resolver, emailConfig });
      const fromHeader = resolveSenderHeaderForResend(emailConfig);
      const resend = new Resend(resendKey);
      const resendAttachments = attachments.map((att) => ({
        filename: att.filename,
        content: fs.readFileSync(att.path),
        contentType: att.contentType,
        inlineContentId: att.cid
      }));

      const { data, error } = await resend.emails.send({
        from: fromHeader,
        replyTo,
        to: [cleanTo],
        subject: cleanSubject,
        html,
        ...(resendAttachments.length > 0 ? { attachments: resendAttachments } : {})
      });

      if (error || !data?.id) {
        const msg = error?.message || 'Resend rechazó el envío del correo.';
        lastProviderError = `Resend: ${msg}`;
        console.error(`[EMAIL ERROR Resend] ${logContext} -> ${cleanTo}:`, msg);
      } else {
        console.log(`[EMAIL] Correo enviado vía Resend (id=${data.id}) a ${cleanTo} (${logContext})`);
        return {
          sent: true,
          simulated: false,
          mode: 'resend',
          messageId: data.id
        };
      }
    } catch (err) {
      lastProviderError = `Resend: ${err.message}`;
      console.error(`[EMAIL ERROR Resend] ${logContext} -> ${cleanTo}:`, err.message);
    }
  }

  // 2. Nodemailer SMTP (credenciales por tenant desde TenantIntegration)
  const smtpUser = cleanEnv(emailConfig?.smtpUser);
  const smtpPass = cleanEnv(emailConfig?.smtpPass);
  if (emailConfig && smtpUser && smtpPass && !isPlaceholderConfigValue(smtpUser)) {
    try {
      const { resolver, attachments } = createAssetResolver(baseUrl, true);
      const html = buildFn({ baseUrl, assetResolver: resolver, emailConfig });
      const transporter = createSmtpTransporter(emailConfig);
      const info = await transporter.sendMail({
        from: resolveSenderHeaderForSmtp(smtpUser, emailConfig),
        replyTo,
        to: cleanTo,
        subject: cleanSubject,
        html,
        ...(attachments.length > 0 ? { attachments } : {})
      });
      console.log(`[EMAIL] Correo enviado vía SMTP (id=${info.messageId}) a ${cleanTo} (${logContext})`);
      return {
        sent: true,
        simulated: false,
        mode: 'smtp',
        messageId: info.messageId
      };
    } catch (err) {
      lastProviderError = `SMTP: ${err.message}`;
      console.error(`[EMAIL ERROR SMTP] ${logContext} -> ${cleanTo}:`, err.message);
    }
  }

  // 3. Sin proveedor configurado para el tenant o todos fallaron: reportar sent: false
  const html = buildFn({ baseUrl, emailConfig });
  const reason =
    lastProviderError || 'No hay integración RESEND_SMTP configurada para este tenant (Resend o SMTP).';
  console.warn(
    `[EMAIL SIMULADO - SIN ENVIO REAL] ${cleanSubject} -> ${cleanTo} (${html.length} bytes). Motivo: ${reason}`
  );
  return {
    sent: false,
    simulated: true,
    mode: lastProviderError ? 'provider_error' : 'simulated',
    error: reason,
    htmlLength: html.length
  };
}

async function sendWelcomeEmail(user, options = {}) {
  try {
    const toEmail = user?.email || '';
    const subject = sanitizeEmailHeader(
      'Bienvenido a RollsAndRolls - Tu 15% de descuento ya está activo',
      180
    );
    const res = await dispatchHtmlEmail({
      toEmail,
      subject,
      tenantId: options.tenantId || user?.tenantId || null,
      branchId: options.branchId || user?.branchId || null,
      buildFn: (ctx) => buildWelcomeEmailHtml(user, { ...ctx, ...options }),
      logContext: `Bienvenida ${toEmail}`
    });
    return {
      emailSent: Boolean(res.sent),
      simulated: Boolean(res.simulated),
      mode: res.mode,
      error: res.error || null
    };
  } catch (err) {
    console.error('[EMAIL WARN] Fallo controlado en sendWelcomeEmail:', err.message);
    return { emailSent: false, simulated: false, mode: 'error', error: err.message };
  }
}

async function sendOrderConfirmationEmail(order, options = {}) {
  try {
    const toEmail = resolveCustomerEmail(order);
    const branch = resolveBranchForOrder(order);
    const subject = sanitizeEmailHeader(
      `Confirmación de Pedido #${order.orderNumber} | ${branch.commune || 'Chile'}`,
      180
    );
    const res = await dispatchHtmlEmail({
      toEmail,
      subject,
      tenantId: options.tenantId || order?.tenantId || null,
      branchId: options.branchId || order?.branchId || null,
      buildFn: (ctx) => buildOrderConfirmationHtml(order, { ...ctx, ...options }),
      logContext: `Confirmación #${order.orderNumber}`
    });
    return {
      emailSent: Boolean(res.sent),
      simulated: Boolean(res.simulated),
      mode: res.mode,
      error: res.error || null
    };
  } catch (err) {
    console.error('[EMAIL WARN] Fallo controlado en sendOrderConfirmationEmail:', err.message);
    return { emailSent: false, simulated: false, mode: 'error', error: err.message };
  }
}

async function sendOrderStatusUpdateEmail(order, statusType = 'READY', options = {}) {
  try {
    const toEmail = resolveCustomerEmail(order);
    const branch = resolveBranchForOrder(order);
    const normalizedStatus =
      statusType === 'ON_WAY' || (statusType !== 'READY' && order?.deliveryType === 'DELIVERY')
        ? 'ON_WAY'
        : 'READY';
    const subject = sanitizeEmailHeader(
      normalizedStatus === 'ON_WAY'
        ? `Tu pedido #${order.orderNumber} va en camino | ${branch.commune || 'Chile'}`
        : `Tu pedido #${order.orderNumber} está listo para retirar | ${branch.commune || 'Chile'}`,
      180
    );

    const res = await dispatchHtmlEmail({
      toEmail,
      subject,
      tenantId: options.tenantId || order?.tenantId || null,
      branchId: options.branchId || order?.branchId || null,
      buildFn: (ctx) => buildOrderStatusUpdateHtml(order, normalizedStatus, { ...ctx, ...options }),
      logContext: `Estado ${normalizedStatus} #${order.orderNumber}`
    });
    return {
      emailSent: Boolean(res.sent),
      simulated: Boolean(res.simulated),
      mode: res.mode || 'none',
      error: res.error || null
    };
  } catch (err) {
    console.error('[EMAIL WARN] Fallo controlado en sendOrderStatusUpdateEmail:', err.message);
    return { emailSent: false, simulated: false, mode: 'error', error: err.message };
  }
}

async function sendEmailDiagnosticTest(toEmail, options = {}) {
  const sampleUser = {
    firstName: 'Equipo Admin',
    email: toEmail,
    emailVerified: true
  };
  return dispatchHtmlEmail({
    toEmail,
    subject: 'Prueba de entregabilidad y plantilla visual | MountainCorp SaaS',
    tenantId: options.tenantId || null,
    branchId: options.branchId || null,
    buildFn: (ctx) => buildWelcomeEmailHtml(sampleUser, { ...ctx, ...options, isEmailVerified: true }),
    logContext: `Prueba diagnóstica SuperAdmin -> ${toEmail}`
  });
}

function buildLoyaltyRewardEmailHtml(user, options = {}) {
  const baseUrl = getPublicBaseUrl(options.baseUrl);
  const assetResolver =
    options.assetResolver ||
    (options.useCid ? createAssetResolver(baseUrl, true).resolver : (p) => toAbsoluteAssetUrl(p, baseUrl));

  const firstName = sanitizeTextField(user?.firstName || 'Cliente', 60);
  const grantType = options.grantType === 'BIRTHDAY' ? 'BIRTHDAY' : 'FREQUENT_CUSTOMER';
  const couponCode = sanitizeTextField(options.couponCode || '', 40).toUpperCase();
  const discountType = options.discountType === 'FIXED' ? 'FIXED' : 'PERCENT';
  const discountValue = Math.max(1, Math.round(Number(options.discountValue) || 15));
  const discountLabel =
    discountType === 'PERCENT'
      ? `${discountValue}% de descuento en tu próximo pedido`
      : `${formatCLP(discountValue)} de descuento directo en tu pedido`;
  const expiresFormatted = options.expiresAt
    ? new Intl.DateTimeFormat('es-CL', {
        timeZone: 'America/Santiago',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }).format(new Date(options.expiresAt))
    : 'Vigente por tiempo limitado';
  const adminNote = sanitizeTextField(options.adminNote || '', 220);
  const branchName = sanitizeTextField(options.branchName || 'RollsAndRolls Chile', 90);
  const logoSrc = sanitizeSafeUrl(assetResolver('/assets/logo.png', 'logoBrand'));
  const menuUrl = sanitizeSafeUrl(`${baseUrl}/index.html`);
  const profileUrl = sanitizeSafeUrl(`${baseUrl}/perfil.html`);
  const unsubscribeUrl = sanitizeSafeUrl(options.unsubscribeUrl || `${baseUrl}/perfil.html`);

  const isBirthday = grantType === 'BIRTHDAY';
  const badgeText = isBirthday ? 'REGALO DE CUMPLEAÑOS' : 'CLIENTE FRECUENTE';
  const badgeColor = isBirthday ? '#009B7A' : '#FF6B2C';
  const headline = isBirthday
    ? `¡Feliz cumpleaños, ${firstName}!`
    : `¡Gracias por preferirnos, ${firstName}!`;
  const introText = isBirthday
    ? `En RollsAndRolls queremos celebrar contigo tu cumpleaños con un beneficio especial aprobado por nuestro equipo (${branchName}).`
    : `Valoramos tu preferencia y fidelidad. Nuestro equipo (${branchName}) aprobó un beneficio exclusivo para tu próxima compra online.`;
  const preheaderText = isBirthday
    ? `${firstName}, tienes un regalo de cumpleaños en RollsAndRolls: ${discountLabel} con el código ${couponCode}.`
    : `${firstName}, recibiste un beneficio por ser cliente frecuente: ${discountLabel} con el código ${couponCode}.`;

  const noteBlockHtml = adminNote
    ? `
      <div style="margin-top:14px;padding:12px 14px;background-color:#151A24;border:1px solid #2B3345;border-radius:10px;font-size:13px;color:#E2E8F0;line-height:1.5;">
        <strong style="color:#FF8A57;font-size:11px;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:3px;">Mensaje del equipo RollsAndRolls</strong>
        ${escapeHtml(adminNote)}
      </div>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(headline)} | RollsAndRolls</title>
</head>
<body style="margin:0;padding:0;background-color:#0F1115;color:#FFFFFF;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  ${buildPreheaderHtml(preheaderText)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0F1115;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:#181B22;border:1px solid #262B36;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-bottom:1px solid #262B36;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;width:54px;">
                    <img src="${escapeHtml(logoSrc)}" alt="RollsAndRolls" width="44" height="44" style="width:44px;height:44px;border-radius:10px;display:block;object-fit:cover;border:1px solid #FF6B2C;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:17px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;">
                      ROLLS <span style="color:#FF6B2C;">&amp; ROLLS</span>
                    </div>
                    <div style="font-size:12px;color:#94A3B8;margin-top:2px;">
                      Pudahuel, Santiago
                    </div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${badgeColor};color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;">
                      ${escapeHtml(badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 24px;">
              <h1 style="margin:0 0 10px;font-size:24px;line-height:1.25;font-weight:800;color:#FFFFFF;">
                ${escapeHtml(headline)}
              </h1>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#CBD5E1;">
                ${escapeHtml(introText)}
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#12151C;border:1px solid #2B3140;border-left:4px solid ${badgeColor};border-radius:12px;margin-bottom:22px;">
                <tr>
                  <td style="padding:20px;">
                    <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:${badgeColor};margin-bottom:6px;">
                      ${escapeHtml(discountLabel)}
                    </div>
                    <div style="margin:12px 0;display:inline-block;padding:10px 18px;background-color:#0F1115;border:1px dashed ${badgeColor};border-radius:8px;font-family:monospace;font-size:18px;font-weight:800;letter-spacing:0.09em;color:#FFFFFF;">
                      ${escapeHtml(couponCode)}
                    </div>
                    <div style="font-size:12px;color:#94A3B8;line-height:1.5;">
                      Válido hasta el <strong style="color:#E2E8F0;">${escapeHtml(expiresFormatted)}</strong>. Cupón personal e intransferible ya vinculado a tu cuenta.
                    </div>
                    ${noteBlockHtml}
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(menuUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;background-color:#FF6B2C;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;margin:4px;">
                      Ir a la Carta y Usar Cupón
                    </a>
                    <a href="${escapeHtml(profileUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:#1E2430;border:1px solid #333B4D;color:#E2E8F0;text-decoration:none;font-size:13px;font-weight:600;border-radius:10px;margin:4px;">
                      Ver Mis Cupones en Perfil
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-top:1px solid #262B36;text-align:center;">
              <div style="font-size:12px;font-weight:700;color:#CBD5E1;">
                RollsAndRolls Chile · Programa de Beneficios y Transparencia (Ley N° 21.719)
              </div>
              <div style="font-size:11px;color:#94A3B8;margin-top:6px;line-height:1.5;">
                Recibes este beneficio porque autorizaste voluntariamente comunicaciones de cumpleaños y fidelización en tu perfil. Puedes revocar esta autorización en cualquier momento haciendo clic aquí:
              </div>
              <div style="margin-top:8px;">
                <a href="${escapeHtml(unsubscribeUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:#FF8A57;text-decoration:underline;font-weight:600;">
                  Dejar de recibir beneficios y promociones
                </a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendLoyaltyRewardEmail(user, options = {}) {
  try {
    const toEmail = user?.email || '';
    const isBirthday = options.grantType === 'BIRTHDAY';
    const subject = sanitizeEmailHeader(
      isBirthday
        ? `¡Feliz cumpleaños ${sanitizeTextField(user?.firstName || '', 40)}! Tu cupón de regalo te espera | RollsAndRolls`
        : `Beneficio exclusivo de Cliente Frecuente para ti | RollsAndRolls`,
      180
    );
    const res = await dispatchHtmlEmail({
      toEmail,
      subject,
      tenantId: options.tenantId || user?.tenantId || null,
      branchId: options.branchId || user?.branchId || null,
      buildFn: (ctx) => buildLoyaltyRewardEmailHtml(user, { ...ctx, ...options }),
      logContext: `Fidelización ${options.grantType || 'VIP'} -> ${toEmail}`
    });
    return {
      emailSent: Boolean(res.sent),
      simulated: Boolean(res.simulated),
      mode: res.mode || 'none',
      error: res.error || null
    };
  } catch (err) {
    console.error('[EMAIL WARN] Fallo controlado en sendLoyaltyRewardEmail:', err.message);
    return { emailSent: false, simulated: false, mode: 'error', error: err.message };
  }
}

/**
 * Plantilla de recuperación de contraseña para usuarios corporativos/admin (Módulo 2 IAM).
 * Aplica escape HTML estricto sobre todos los campos dinámicos y valida esquemas URL seguros.
 */
function buildAdminPasswordResetEmailHtml(user, options = {}) {
  const baseUrl = getPublicBaseUrl(options.baseUrl);
  const assetResolver =
    options.assetResolver ||
    (options.useCid ? createAssetResolver(baseUrl, true).resolver : (p) => toAbsoluteAssetUrl(p, baseUrl));

  const firstName = sanitizeTextField(user?.firstName || 'Administrador', 60);
  const tenantName = sanitizeTextField(options.tenantName || 'MountainCorp SaaS', 90);
  const ttlMinutes = Math.max(5, Math.min(60, Number(options.ttlMinutes) || 15));
  const resetUrl = sanitizeSafeUrl(options.resetUrl || '');
  const logoSrc = sanitizeSafeUrl(assetResolver('/assets/logo.png', 'logoReset'));
  const replyTo = getReplyToAddress(options.emailConfig);
  const preheaderText = `Solicitud de recuperación de contraseña para ${tenantName}. El enlace de un solo uso caduca en ${ttlMinutes} minutos.`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Recuperación de contraseña · ${escapeHtml(tenantName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0F1115;color:#FFFFFF;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  ${buildPreheaderHtml(preheaderText)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0F1115;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#181B22;border:1px solid #262B36;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#12151B;padding:18px 24px;border-bottom:1px solid #262B36;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;width:54px;">
                    ${
                      logoSrc
                        ? `<img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(
                            tenantName
                          )}" width="44" height="44" style="width:44px;height:44px;border-radius:10px;display:block;object-fit:cover;border:1px solid #FF6B2C;" />`
                        : ''
                    }
                  </td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:16px;font-weight:800;color:#FFFFFF;">${escapeHtml(tenantName)}</div>
                    <div style="font-size:12px;color:#94A3B8;margin-top:2px;">Seguridad de Acceso Corporativo</div>
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:#FF6B2C;color:#FFFFFF;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;">
                      TOKEN ${ttlMinutes} MIN
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 24px;">
              <h1 style="margin:0 0 10px;font-size:22px;line-height:1.3;font-weight:800;color:#FFFFFF;">
                Hola ${escapeHtml(firstName)}, restablece tu contraseña
              </h1>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#CBD5E1;">
                Recibimos una solicitud para restablecer la contraseña de tu cuenta administrativa en <strong style="color:#FFFFFF;">${escapeHtml(
                  tenantName
                )}</strong>.
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#12151C;border:1px solid #2B3140;border-left:4px solid #FF6B2C;border-radius:12px;margin-bottom:22px;">
                <tr>
                  <td style="padding:18px;font-size:13px;color:#CBD5E1;line-height:1.55;">
                    <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#FF8A57;margin-bottom:6px;">
                      Enlace temporal de un solo uso
                    </div>
                    Este enlace caduca en <strong>${ttlMinutes} minutos</strong> y se invalida automáticamente después de ser utilizado. Al completar el cambio se cerrarán todas tus sesiones activas.
                  </td>
                </tr>
              </table>

              ${
                resetUrl
                  ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:22px;">
                      <tr>
                        <td align="center">
                          <a href="${escapeHtml(
                            resetUrl
                          )}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;background-color:#FF6B2C;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;">
                            Restablecer mi contraseña
                          </a>
                        </td>
                      </tr>
                    </table>`
                  : ''
              }

              <p style="margin:0;font-size:12px;line-height:1.55;color:#94A3B8;">
                Si no solicitaste este restablecimiento, ignora este mensaje de forma segura. Tu contraseña actual permanecerá sin cambios. Para asistencia escribe a <strong style="color:#CBD5E1;">${escapeHtml(
                  replyTo
                )}</strong>.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendAdminPasswordResetEmail(user, options = {}) {
  try {
    const toEmail = user?.email || '';
    const tenantLabel = sanitizeTextField(options.tenantName || 'MountainCorp SaaS', 80);
    const subject = sanitizeEmailHeader(`Restablecimiento de contraseña | ${tenantLabel}`, 180);
    const res = await dispatchHtmlEmail({
      toEmail,
      subject,
      tenantId: options.tenantId || user?.tenantId || null,
      branchId: options.branchId || user?.branchId || null,
      buildFn: (ctx) => buildAdminPasswordResetEmailHtml(user, { ...ctx, ...options }),
      logContext: `Reset Admin Password -> ${toEmail}`
    });
    return {
      emailSent: Boolean(res.sent),
      simulated: Boolean(res.simulated),
      mode: res.mode || 'none',
      error: res.error || null
    };
  } catch (err) {
    console.error('[EMAIL WARN] Fallo controlado en sendAdminPasswordResetEmail:', err.message);
    return { emailSent: false, simulated: false, mode: 'error', error: err.message };
  }
}

module.exports = {
  formatOrderItemRollSummary,
  resolveCustomerEmail,
  buildWelcomeEmailHtml,
  buildOrderConfirmationHtml,
  buildOrderStatusUpdateHtml,
  buildLoyaltyRewardEmailHtml,
  buildAdminPasswordResetEmailHtml,
  dispatchHtmlEmail,
  sendWelcomeEmail,
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
  sendLoyaltyRewardEmail,
  sendAdminPasswordResetEmail,
  sendEmailDiagnosticTest,
  setEmailDispatcherForTests
};
