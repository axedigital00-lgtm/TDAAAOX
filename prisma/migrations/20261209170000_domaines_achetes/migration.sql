-- Noms de domaine achetés par les marchands chez le registraire (lib/registraire.ts).
CREATE TABLE "DomaineAchete" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "domaine" TEXT NOT NULL,
  "statut" TEXT NOT NULL DEFAULT 'paiement',
  "prixUsd" DOUBLE PRECISION NOT NULL,
  "prixXaf" INTEGER NOT NULL,
  "paiementId" TEXT,
  "expireLe" TIMESTAMP(3),
  "erreur" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DomaineAchete_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DomaineAchete_paiementId_key" ON "DomaineAchete"("paiementId");
CREATE INDEX "DomaineAchete_tenantId_idx" ON "DomaineAchete"("tenantId");
CREATE INDEX "DomaineAchete_domaine_idx" ON "DomaineAchete"("domaine");
