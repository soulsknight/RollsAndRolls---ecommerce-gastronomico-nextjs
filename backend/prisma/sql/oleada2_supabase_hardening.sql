-- ============================================================================
-- Oleada 2 (AUD-17 y AUD-18) — Hardening e Índices para Supabase (PostgreSQL)
-- Ejecutar en Supabase SQL Editor DESPUÉS de aplicar `npx prisma db push`
-- (No ejecutar dentro de una transacción única si se usa CONCURRENTLY).
-- ============================================================================

-- 1. AUD-17: Índice único parcial para impedir duplicados concurrentes de
--    beneficio de cumpleaños (BIRTHDAY) para el mismo usuario en el mismo año.
--    Nota: En Supabase SQL Editor, ejecutar esta sentencia por separado (fuera de BEGIN/COMMIT).
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "LoyaltyGrant_userId_birthday_periodKey_key"
  ON public."LoyaltyGrant" ("userId", "periodKey")
  WHERE "grantType" = 'BIRTHDAY';

-- 2. AUD-18: Habilitar Row Level Security (RLS) en las 15 tablas del esquema `public`.
--    Al habilitar RLS sin políticas para `anon` / `authenticated`, se bloquea todo acceso
--    directo vía PostgREST / Supabase Data API, mientras Prisma (rol `postgres`) opera normalmente.
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."EmailVerificationToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Address" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."BranchProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Coupon" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."UserCoupon" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Branch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StoreSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SupportTicket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LoyaltyGrant" ENABLE ROW LEVEL SECURITY;
