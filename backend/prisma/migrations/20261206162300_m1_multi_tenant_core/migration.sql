-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'TRIAL', 'SUSPENDED');

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalName" TEXT,
    "rut" TEXT,
    "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
    "planCode" TEXT NOT NULL DEFAULT 'BASE',
    "timezone" TEXT NOT NULL DEFAULT 'America/Santiago',
    "currency" TEXT NOT NULL DEFAULT 'CLP',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantDomain" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "sslStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "logoUrl" TEXT,
    "faviconUrl" TEXT,
    "colorsJson" JSONB,
    "fontFamily" TEXT DEFAULT 'Inter',
    "isManuallyPaused" BOOLEAN NOT NULL DEFAULT false,
    "openTime" TEXT NOT NULL DEFAULT '11:30',
    "closeTime" TEXT NOT NULL DEFAULT '23:00',
    "weeklyScheduleJson" JSONB,
    "deliveryFixedPrice" INTEGER NOT NULL DEFAULT 1500,
    "weatherSurchargeActive" BOOLEAN NOT NULL DEFAULT false,
    "weatherSurchargeAmount" INTEGER NOT NULL DEFAULT 500,
    "junaebAcceptedText" TEXT NOT NULL DEFAULT 'Sí, aceptamos tarjeta Junaeb (Sodexo/Pluxee, Edenred y Amipass) directamente en el mesón de todos nuestros locales, además de efectivo, tarjetas de débito/crédito y transferencia.',
    "enabledModulesJson" JSONB,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TenantSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE UNIQUE INDEX "TenantDomain_domain_key" ON "TenantDomain"("domain");

-- CreateIndex
CREATE INDEX "TenantDomain_tenantId_idx" ON "TenantDomain"("tenantId");

-- CreateIndex
CREATE INDEX "TenantDomain_tenantId_isPrimary_idx" ON "TenantDomain"("tenantId", "isPrimary");

-- CreateIndex
CREATE UNIQUE INDEX "TenantSettings_tenantId_key" ON "TenantSettings"("tenantId");

-- Seed Tenant #1 ("1010 Sushi Express") para migración lossless de registros existentes
INSERT INTO "Tenant" ("id", "slug", "name", "legalName", "status", "planCode", "timezone", "currency", "updatedAt")
VALUES (
    'tenant-1010-sushi',
    '1010-sushi',
    '1010 Sushi Express',
    '1010 Sushi Express SpA',
    'ACTIVE',
    'PRO',
    'America/Santiago',
    'CLP',
    CURRENT_TIMESTAMP
)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "TenantDomain" ("id", "tenantId", "domain", "isPrimary", "sslStatus", "verifiedAt")
SELECT
    'domain-1010-sushi-primary',
    t."id",
    '1010sushiexpress.cl',
    true,
    'ACTIVE',
    CURRENT_TIMESTAMP
FROM "Tenant" t
WHERE t."slug" = '1010-sushi'
ON CONFLICT ("domain") DO NOTHING;

-- Migrar StoreSettings singleton (si existe) hacia TenantSettings del Tenant #1
INSERT INTO "TenantSettings" (
    "id",
    "tenantId",
    "isManuallyPaused",
    "openTime",
    "closeTime",
    "weeklyScheduleJson",
    "deliveryFixedPrice",
    "weatherSurchargeActive",
    "weatherSurchargeAmount",
    "junaebAcceptedText",
    "updatedAt"
)
SELECT
    'settings-1010-sushi',
    t."id",
    ss."isManuallyPaused",
    ss."openTime",
    ss."closeTime",
    ss."weeklyScheduleJson",
    ss."deliveryFixedPrice",
    ss."weatherSurchargeActive",
    ss."weatherSurchargeAmount",
    ss."junaebAcceptedText",
    COALESCE(ss."updatedAt", CURRENT_TIMESTAMP)
FROM "StoreSettings" ss
CROSS JOIN "Tenant" t
WHERE ss."id" = 1 AND t."slug" = '1010-sushi'
ON CONFLICT ("tenantId") DO NOTHING;

-- DropIndex (claves únicas globales reemplazadas por compuestas por tenantId)
DROP INDEX IF EXISTS "BranchProduct_branchId_productId_key";
DROP INDEX IF EXISTS "Category_slug_key";
DROP INDEX IF EXISTS "Coupon_code_key";
DROP INDEX IF EXISTS "User_email_key";
DROP INDEX IF EXISTS "User_googleId_key";

-- AlterTable + Backfill lossless hacia Tenant #1
ALTER TABLE "Address" ADD COLUMN "tenantId" TEXT;
UPDATE "Address" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Address" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "AuditLog" ADD COLUMN "tenantId" TEXT;
UPDATE "AuditLog" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "AuditLog" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Branch" ADD COLUMN "tenantId" TEXT;
UPDATE "Branch" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Branch" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "BranchProduct" ADD COLUMN "tenantId" TEXT;
UPDATE "BranchProduct" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "BranchProduct" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Category" ADD COLUMN "tenantId" TEXT;
UPDATE "Category" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Category" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Coupon" ADD COLUMN "tenantId" TEXT;
UPDATE "Coupon" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Coupon" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "LoyaltyGrant" ADD COLUMN "tenantId" TEXT;
UPDATE "LoyaltyGrant" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "LoyaltyGrant" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Order" ADD COLUMN "tenantId" TEXT;
UPDATE "Order" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Order" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Product" ADD COLUMN "tenantId" TEXT;
UPDATE "Product" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "Product" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "SupportTicket" ADD COLUMN "tenantId" TEXT;
UPDATE "SupportTicket" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "SupportTicket" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "User" ADD COLUMN "tenantId" TEXT;
UPDATE "User" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "slug" = '1010-sushi' LIMIT 1) WHERE "tenantId" IS NULL;
ALTER TABLE "User" ALTER COLUMN "tenantId" SET NOT NULL;

-- DropTable singleton StoreSettings (ya migrado a TenantSettings)
DROP TABLE "StoreSettings";

-- CreateIndex
CREATE INDEX "Address_tenantId_idx" ON "Address"("tenantId");
CREATE INDEX "Address_tenantId_userId_idx" ON "Address"("tenantId", "userId");

CREATE INDEX "AuditLog_tenantId_idx" ON "AuditLog"("tenantId");
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog"("tenantId", "createdAt" DESC);

CREATE INDEX "Branch_tenantId_idx" ON "Branch"("tenantId");

CREATE INDEX "BranchProduct_tenantId_idx" ON "BranchProduct"("tenantId");
CREATE INDEX "BranchProduct_tenantId_branchId_idx" ON "BranchProduct"("tenantId", "branchId");
CREATE UNIQUE INDEX "BranchProduct_tenantId_branchId_productId_key" ON "BranchProduct"("tenantId", "branchId", "productId");

CREATE INDEX "Category_tenantId_idx" ON "Category"("tenantId");
CREATE UNIQUE INDEX "Category_tenantId_slug_key" ON "Category"("tenantId", "slug");

CREATE INDEX "Coupon_tenantId_idx" ON "Coupon"("tenantId");
CREATE UNIQUE INDEX "Coupon_tenantId_code_key" ON "Coupon"("tenantId", "code");

CREATE INDEX "LoyaltyGrant_tenantId_idx" ON "LoyaltyGrant"("tenantId");
CREATE INDEX "LoyaltyGrant_tenantId_grantType_periodKey_idx" ON "LoyaltyGrant"("tenantId", "grantType", "periodKey");

CREATE INDEX "Order_tenantId_idx" ON "Order"("tenantId");
CREATE INDEX "Order_tenantId_branchId_paymentStatus_orderStatus_createdAt_idx" ON "Order"("tenantId", "branchId", "paymentStatus", "orderStatus", "createdAt" DESC);
CREATE UNIQUE INDEX "Order_tenantId_orderNumber_key" ON "Order"("tenantId", "orderNumber");

CREATE INDEX "Product_tenantId_idx" ON "Product"("tenantId");
CREATE INDEX "Product_tenantId_categoryId_idx" ON "Product"("tenantId", "categoryId");

CREATE INDEX "SupportTicket_tenantId_idx" ON "SupportTicket"("tenantId");
CREATE INDEX "SupportTicket_tenantId_createdAt_idx" ON "SupportTicket"("tenantId", "createdAt");

CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");
CREATE INDEX "User_tenantId_role_idx" ON "User"("tenantId", "role");
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId", "email");
CREATE UNIQUE INDEX "User_tenantId_googleId_key" ON "User"("tenantId", "googleId");

-- AddForeignKey
ALTER TABLE "TenantDomain" ADD CONSTRAINT "TenantDomain_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TenantSettings" ADD CONSTRAINT "TenantSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BranchProduct" ADD CONSTRAINT "BranchProduct_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoyaltyGrant" ADD CONSTRAINT "LoyaltyGrant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
