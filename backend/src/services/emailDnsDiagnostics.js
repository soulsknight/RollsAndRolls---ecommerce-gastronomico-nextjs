const dns = require('dns').promises;
const { validateAndNormalizeEmail, sanitizeEmailHeader } = require('../config/emailSecurity');
const { isTurnstileConfigured } = require('../config/turnstile');
const { getCurrentTenantId } = require('../config/tenantPrisma');
const {
  resolveEmailCredentials,
  resolveMercadoPagoCredentials
} = require('../modules/tenants/tenantIntegrations.service');

function cleanEnv(val) {
  return String(val || '')
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function isPlaceholder(val) {
  const lower = String(val || '').toLowerCase();
  return (
    !lower ||
    lower.startsWith('re_...') ||
    lower.includes('tudominio.cl') ||
    lower.includes('tu_webhook_secret') ||
    lower.includes('tu_access_token')
  );
}

async function getEmailProviderSummary(tenantId = null) {
  const activeTenantId = tenantId || getCurrentTenantId() || null;
  const [emailConfig, mpConfig] = activeTenantId
    ? await Promise.all([
        resolveEmailCredentials(activeTenantId),
        resolveMercadoPagoCredentials(activeTenantId)
      ])
    : [null, null];

  const resendKey = cleanEnv(emailConfig?.resendApiKey);
  const smtpHost = cleanEnv(emailConfig?.smtpHost);
  const smtpPort = Number(emailConfig?.smtpPort) || (smtpHost ? 587 : 465);
  const smtpUser = cleanEnv(emailConfig?.smtpUser);
  const smtpPass = cleanEnv(emailConfig?.smtpPass);
  const emailFrom = sanitizeEmailHeader(cleanEnv(emailConfig?.emailFrom), 180);
  const replyTo = sanitizeEmailHeader(cleanEnv(emailConfig?.replyTo) || 'contacto@rollsandrolls.cl', 180);
  const explicitDomain = cleanEnv(emailConfig?.emailDomain).toLowerCase();

  const resendConfigured = Boolean(resendKey && !isPlaceholder(resendKey) && resendKey.length > 10);
  const smtpConfigured = Boolean(smtpUser && smtpPass && !isPlaceholder(smtpUser));
  const fromEmailOnly = (emailFrom.match(/<([^>]+)>/)?.[1] || emailFrom).trim().toLowerCase();
  const fromCheck = validateAndNormalizeEmail(fromEmailOnly);
  const fromIsPlaceholder = isPlaceholder(emailFrom);
  const fromDomain = fromCheck.valid ? fromCheck.email.split('@')[1] : '';

  const targetDomain =
    explicitDomain && !isPlaceholder(explicitDomain)
      ? explicitDomain
      : fromDomain && !['gmail.com', 'resend.dev', 'outlook.com'].includes(fromDomain)
        ? fromDomain
        : 'rollsandrolls.cl';

  let activeProvider = 'unconfigured';
  if (emailConfig?.transport === 'smtp' && smtpConfigured) activeProvider = 'smtp';
  else if (resendConfigured) activeProvider = 'resend';
  else if (smtpConfigured) activeProvider = 'smtp';

  const webhookSecret = cleanEnv(mpConfig?.webhookSecret);
  const webhookConfigured = Boolean(webhookSecret && !isPlaceholder(webhookSecret));

  return {
    activeProvider,
    resendConfigured,
    smtpConfigured,
    smtpHost: smtpHost || (smtpConfigured ? 'smtp.gmail.com' : ''),
    smtpPort: smtpConfigured ? smtpPort : null,
    emailFromConfigured: Boolean(emailFrom && !fromIsPlaceholder),
    effectiveFrom:
      resendConfigured && !fromIsPlaceholder && fromEmailOnly
        ? emailFrom
        : resendConfigured
          ? 'RollsAndRolls <onboarding@resend.dev>'
          : smtpConfigured
            ? `RollsAndRolls <${smtpUser}>`
            : 'No configurado',
    replyTo,
    targetDomain,
    webhookConfigured,
    turnstileConfigured: isTurnstileConfigured()
  };
}

async function resolveTxtSafe(hostname, timeoutMs = 4000) {
  let timer = null;
  try {
    const query = dns.resolveTxt(hostname);
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('DNS lookup timeout')), timeoutMs);
    });
    const records = await Promise.race([query, timeout]);
    return {
      ok: true,
      values: (records || []).map((parts) => parts.join(''))
    };
  } catch (err) {
    return {
      ok: false,
      code: err.code || 'DNS_ERROR',
      message: err.message,
      values: []
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runEmailDiagnostics(tenantId = null) {
  const summary = await getEmailProviderSummary(tenantId);
  const domain = summary.targetDomain || 'rollsandrolls.cl';

  const [spfRoot, spfSend, dkimResend, dkimGoogle, dmarcRes] = await Promise.all([
    resolveTxtSafe(domain),
    resolveTxtSafe(`send.${domain}`),
    resolveTxtSafe(`resend._domainkey.${domain}`),
    resolveTxtSafe(`google._domainkey.${domain}`),
    resolveTxtSafe(`_dmarc.${domain}`)
  ]);

  const spfRecords = [...spfRoot.values, ...spfSend.values].filter((v) => /^v=spf1\b/i.test(v.trim()));
  const dkimRecords = [
    ...dkimResend.values.map((v) => ({ selector: 'resend._domainkey', value: v })),
    ...dkimGoogle.values.map((v) => ({ selector: 'google._domainkey', value: v }))
  ].filter((item) => /v=DKIM1|k=rsa|p=/i.test(item.value));
  const dmarcRecords = dmarcRes.values.filter((v) => /^v=DMARC1\b/i.test(v.trim()));

  const dmarcPolicyMatch = (dmarcRecords[0] || '').match(/\bp=(none|quarantine|reject)\b/i);
  const dmarcPolicy = dmarcPolicyMatch ? dmarcPolicyMatch[1].toLowerCase() : null;

  const warnings = [];
  if (summary.activeProvider === 'unconfigured') {
    warnings.push(
      'No hay proveedor activo de correo en TenantIntegration RESEND_SMTP (configura Resend o SMTP para este tenant).'
    );
  }
  if (!summary.emailFromConfigured) {
    warnings.push(
      'emailFrom sigue vacío o con placeholder en RESEND_SMTP. Configura un remitente verificado para el tenant.'
    );
  }
  if (spfRecords.length === 0) {
    warnings.push(`No se detectó registro SPF publicado en ${domain} ni send.${domain}.`);
  }
  if (dkimRecords.length === 0) {
    warnings.push(
      `No se detectó firma DKIM activa (resend._domainkey.${domain} o google._domainkey.${domain}).`
    );
  }
  if (dmarcRecords.length === 0) {
    warnings.push(`No se detectó política DMARC en _dmarc.${domain}.`);
  } else if (dmarcPolicy === 'none') {
    warnings.push(
      `DMARC está en modo monitoreo (p=none). Se recomienda avanzar a p=quarantine y luego p=reject.`
    );
  }
  if (!summary.webhookConfigured) {
    warnings.push(
      'webhookSecret de MERCADOPAGO no está configurado en TenantIntegration; configúralo antes de pasar a producción.'
    );
  }
  if (!summary.turnstileConfigured) {
    warnings.push(
      'Cloudflare Turnstile (TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY) aún no está configurado en .env.'
    );
  }

  return {
    checkedAt: new Date().toISOString(),
    provider: summary,
    domain,
    checks: {
      spf: {
        status: spfRecords.length > 0 ? 'ok' : 'missing',
        records: spfRecords,
        errorCode: spfRecords.length === 0 && !spfRoot.ok ? spfRoot.code : null
      },
      dkim: {
        status: dkimRecords.length > 0 ? 'ok' : 'missing',
        records: dkimRecords
      },
      dmarc: {
        status:
          dmarcRecords.length === 0
            ? 'missing'
            : dmarcPolicy === 'reject' || dmarcPolicy === 'quarantine'
              ? 'ok'
              : 'warning',
        policy: dmarcPolicy,
        records: dmarcRecords
      },
      webhookSecret: {
        status: summary.webhookConfigured ? 'ok' : 'warning'
      },
      turnstile: {
        status: summary.turnstileConfigured ? 'ok' : 'warning'
      }
    },
    recommendedRecords: [
      {
        purpose: 'SPF (Resend Subdominio + Google Workspace en raíz)',
        type: 'TXT',
        host: domain,
        value: 'v=spf1 include:_spf.google.com include:amazonses.com ~all',
        notes:
          'En Resend, además publica el registro SPF exacto en host "send" según el panel de Resend Domains.'
      },
      {
        purpose: 'DKIM (Firma Criptográfica Resend)',
        type: 'TXT',
        host: `resend._domainkey.${domain}`,
        value: 'p=<clave_publica_rsa_generada_por_resend>',
        notes: 'Copia el valor exacto entregado en Resend Dashboard > Domains > rollsandrolls.cl.'
      },
      {
        purpose: 'DMARC (Protección Anti-Suplantación)',
        type: 'TXT',
        host: `_dmarc.${domain}`,
        value: `v=DMARC1; p=quarantine; rua=mailto:seguridad@${domain}; adkim=s; aspf=s; pct=100`,
        notes: 'Inicia 7 días con p=quarantine revisando reportes; luego endurece a p=reject.'
      }
    ],
    warnings
  };
}

module.exports = {
  getEmailProviderSummary,
  runEmailDiagnostics
};
