-- Releasit COD AXSO : formulaires par produit, équipe et scripts d appel, réputation partagée, code WhatsApp, Google Sheets. Ajout uniquement.
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN "equipe" JSONB;
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN "scripts" JSONB;
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN "reputationPartagee" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN "otp" JSONB;
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN "sheets" JSONB;
ALTER TABLE "CommandeExpress" ADD COLUMN "otpVerifie" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CommandeExpress" ADD COLUMN "sheetsLigne" INTEGER;

CREATE TABLE "FormulaireProduitReleasit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "produitId" TEXT NOT NULL,
    "formulaire" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FormulaireProduitReleasit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FormulaireProduitReleasit_tenantId_produitId_key" ON "FormulaireProduitReleasit"("tenantId", "produitId");

CREATE TABLE "OtpReleasit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "essais" INTEGER NOT NULL DEFAULT 0,
    "expireA" TIMESTAMP(3) NOT NULL,
    "verifieA" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OtpReleasit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OtpReleasit_cle_key" ON "OtpReleasit"("cle");
CREATE INDEX "OtpReleasit_tenantId_telephone_idx" ON "OtpReleasit"("tenantId", "telephone");
