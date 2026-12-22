/*
  Warnings:

  - You are about to drop the column `dtePdfBase64` on the `Order` table. All the data in the column will be lost.
  - You are about to drop the column `dteXmlBase64` on the `Order` table. All the data in the column will be lost.

*/
-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('MERCADOPAGO', 'TRANSBANK', 'GOOGLE_MAPS', 'RESEND_SMTP', 'DTE_SII');

-- CreateEnum
CREATE TYPE "IntegrationMode" AS ENUM ('SANDBOX', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "WebhookProvider" AS ENUM ('MERCADOPAGO', 'TRANSBANK');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED');

-- AlterTable
ALTER TABLE "Order" DROP COLUMN "dtePdfBase64",
DROP COLUMN "dteXmlBase64",
ADD COLUMN     "dtePdfStorageKey" TEXT,
ADD COLUMN     "dteProvider" TEXT,
ADD COLUMN     "dteXmlStorageKey" TEXT;

-- CreateTable
CREATE TABLE "TenantIntegration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT,
    "provider" "IntegrationProvider" NOT NULL,
    "mode" "IntegrationMode" NOT NULL DEFAULT 'SANDBOX',
    "configPublicJson" JSONB,
    "secretsEncrypted" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TenantIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" "WebhookProvider" NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "processedAt" TIMESTAMPTZ(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TenantIntegration_tenantId_idx" ON "TenantIntegration"("tenantId");

-- CreateIndex
CREATE INDEX "TenantIntegration_tenantId_provider_isActive_idx" ON "TenantIntegration"("tenantId", "provider", "isActive");

-- CreateIndex
CREATE INDEX "TenantIntegration_branchId_idx" ON "TenantIntegration"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "TenantIntegration_tenantId_branchId_provider_key" ON "TenantIntegration"("tenantId", "branchId", "provider");

-- CreateIndex
CREATE INDEX "WebhookEvent_tenantId_idx" ON "WebhookEvent"("tenantId");

-- CreateIndex
CREATE INDEX "WebhookEvent_tenantId_provider_status_idx" ON "WebhookEvent"("tenantId", "provider", "status");

-- CreateIndex
CREATE INDEX "WebhookEvent_createdAt_idx" ON "WebhookEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_tenantId_provider_externalEventId_key" ON "WebhookEvent"("tenantId", "provider", "externalEventId");

-- AddForeignKey
ALTER TABLE "TenantIntegration" ADD CONSTRAINT "TenantIntegration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantIntegration" ADD CONSTRAINT "TenantIntegration_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
