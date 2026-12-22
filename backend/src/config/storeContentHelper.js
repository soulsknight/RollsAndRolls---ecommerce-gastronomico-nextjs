const crypto = require('crypto');
const { prisma } = require('./db');
const { getCurrentTenantId } = require('./tenantPrisma');
const {
  INITIAL_CATALOG_OPTIONS,
  INITIAL_FAQS,
  INITIAL_POLICIES,
  INITIAL_STORE_SETTINGS
} = require('./seedData');

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function slugifyText(value = '', fallback = 'item') {
  const clean = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || `${fallback}-${crypto.randomUUID().slice(0, 6)}`;
}

function normalizeModalCategories(list) {
  const src = Array.isArray(list) ? list : INITIAL_CATALOG_OPTIONS.modalCategories;
  const seen = new Set();
  const result = [];
  src.forEach((item, idx) => {
    const name = String(item?.name || '').trim();
    if (!name) return;
    const id = String(item?.id || `mcat-${slugifyText(name)}`).trim();
    if (seen.has(id)) return;
    seen.add(id);
    const kind = item?.kind === 'filling' ? 'filling' : 'addon';
    result.push({
      id,
      name,
      kind,
      sortOrder: Number.isFinite(Number(item?.sortOrder)) ? Number(item.sortOrder) : idx + 1
    });
  });
  return result.sort((a, b) => a.sortOrder - b.sortOrder);
}

function normalizeOptionItems(list, defaultCategory, prefix) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const name = String(item?.name || '').trim();
    if (!name) continue;
    let id = String(item?.id || `${prefix}-${slugifyText(name)}-${crypto.randomUUID().slice(0, 4)}`).trim();
    if (seen.has(id)) {
      id = `${id}-${crypto.randomUUID().slice(0, 4)}`;
    }
    seen.add(id);
    const modalCategory = String(item?.modalCategory || item?.group || defaultCategory).trim() || defaultCategory;
    const normalized = {
      id,
      name,
      price: Math.max(0, Math.round(Number(item?.price) || 0)),
      modalCategory
    };
    if (prefix === 'add') {
      normalized.group = modalCategory;
    }
    result.push(normalized);
  }
  return result;
}

function normalizeCatalogOptions(rawOpts) {
  if (!rawOpts || typeof rawOpts !== 'object') {
    return deepClone(INITIAL_CATALOG_OPTIONS);
  }
  const modalCategories = normalizeModalCategories(
    Array.isArray(rawOpts.modalCategories) ? rawOpts.modalCategories : INITIAL_CATALOG_OPTIONS.modalCategories
  );
  const proteins = normalizeOptionItems(
    Array.isArray(rawOpts.proteins) ? rawOpts.proteins : INITIAL_CATALOG_OPTIONS.proteins,
    'Proteínas',
    'prot'
  );
  const wrappings = normalizeOptionItems(
    Array.isArray(rawOpts.wrappings) ? rawOpts.wrappings : INITIAL_CATALOG_OPTIONS.wrappings,
    'Envolturas',
    'env'
  );
  const addons = normalizeOptionItems(
    Array.isArray(rawOpts.addons) ? rawOpts.addons : INITIAL_CATALOG_OPTIONS.addons,
    'Salsas',
    'add'
  );
  return { proteins, wrappings, addons, modalCategories };
}

function normalizeFaqs(list) {
  if (!Array.isArray(list)) return deepClone(INITIAL_FAQS);
  return list
    .map((item, idx) => {
      const question = String(item?.question || '').trim();
      const answer = String(item?.answer || '').trim();
      if (!question || !answer) return null;
      return {
        id: String(item?.id || `faq-${crypto.randomUUID().slice(0, 8)}`).trim(),
        category: String(item?.category || 'General').trim() || 'General',
        question,
        answer,
        isActive: item?.isActive !== false,
        sortOrder: Number.isFinite(Number(item?.sortOrder)) ? Number(item.sortOrder) : idx + 1
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item, idx) => ({ ...item, sortOrder: idx + 1 }));
}

function normalizePolicies(list) {
  if (!Array.isArray(list)) return deepClone(INITIAL_POLICIES);
  const defaultPrivacyPolicy = INITIAL_POLICIES.find((p) => p.slug === 'politica-de-privacidad');
  const usedSlugs = new Set();
  return list
    .map((item, idx) => {
      const title = String(item?.title || '').trim();
      const content = String(item?.content || '').trim();
      if (!title || !content) return null;
      let slug = slugifyText(item?.slug || title, 'politica');
      if (usedSlugs.has(slug)) {
        slug = `${slug}-${idx + 1}`;
      }
      usedSlugs.add(slug);

      // Actualiza automáticamente la semilla legacy si ningún administrador la ha personalizado aún
      if (
        slug === 'politica-de-privacidad' &&
        defaultPrivacyPolicy &&
        item?.updatedAt === '2026-01-01T12:00:00.000Z' &&
        !content.includes('21.719')
      ) {
        return {
          ...deepClone(defaultPrivacyPolicy),
          id: String(item?.id || defaultPrivacyPolicy.id).trim(),
          isActive: item?.isActive !== false,
          sortOrder: Number.isFinite(Number(item?.sortOrder)) ? Number(item.sortOrder) : idx + 1
        };
      }

      return {
        id: String(item?.id || `pol-${crypto.randomUUID().slice(0, 8)}`).trim(),
        slug,
        title,
        summary: String(item?.summary || '').trim(),
        content,
        isActive: item?.isActive !== false,
        sortOrder: Number.isFinite(Number(item?.sortOrder)) ? Number(item.sortOrder) : idx + 1,
        updatedAt: item?.updatedAt || new Date().toISOString()
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item, idx) => ({ ...item, sortOrder: idx + 1 }));
}

function extractStoreContentFromSettings(settings) {
  const envelope =
    settings && settings.weeklyScheduleJson && typeof settings.weeklyScheduleJson === 'object'
      ? settings.weeklyScheduleJson
      : {};

  return {
    catalogOptions: normalizeCatalogOptions(envelope.catalogOptions),
    faqs: normalizeFaqs(envelope.faqs),
    policies: normalizePolicies(envelope.policies),
    rawEnvelope: envelope
  };
}

async function getStoreContent(tenantIdOverride = null) {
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
  return extractStoreContentFromSettings(settings || INITIAL_STORE_SETTINGS);
}

async function saveStoreContentPatch(patch = {}, tenantIdOverride = null) {
  const tenantId = tenantIdOverride || getCurrentTenantId();
  if (!tenantId) {
    throw new Error('No se pudo resolver tenantId para actualizar la configuración de tienda.');
  }
  const current = await getStoreContent(tenantId);
  const nextEnvelope = {
    ...(current.rawEnvelope || {}),
    catalogOptions:
      patch.catalogOptions !== undefined
        ? normalizeCatalogOptions(patch.catalogOptions)
        : current.catalogOptions,
    faqs: patch.faqs !== undefined ? normalizeFaqs(patch.faqs) : current.faqs,
    policies: patch.policies !== undefined ? normalizePolicies(patch.policies) : current.policies
  };

  await prisma.tenantSettings.upsert({
    where: { tenantId },
    update: { weeklyScheduleJson: nextEnvelope },
    create: {
      ...INITIAL_STORE_SETTINGS,
      tenantId,
      weeklyScheduleJson: nextEnvelope
    }
  });

  return {
    catalogOptions: nextEnvelope.catalogOptions,
    faqs: nextEnvelope.faqs,
    policies: nextEnvelope.policies
  };
}

module.exports = {
  slugifyText,
  normalizeCatalogOptions,
  normalizeFaqs,
  normalizePolicies,
  extractStoreContentFromSettings,
  getStoreContent,
  saveStoreContentPatch
};
