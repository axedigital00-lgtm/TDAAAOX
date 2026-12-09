-- Référencement des boutiques : annuaire public (le marchand peut en sortir) et date du dernier envoi IndexNow.
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "annuaire" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "indexNowAt" TIMESTAMP(3);
