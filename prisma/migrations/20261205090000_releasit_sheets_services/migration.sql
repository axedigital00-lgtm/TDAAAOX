-- Releasit (Google Sheets, code WhatsApp, formulaire par produit, tourniquet) et suivi des services. Ajouts seulement.
-- AlterTable
ALTER TABLE "ReglagesCommandeExpress" ADD COLUMN     "confirmation" JSONB,
ADD COLUMN     "tour" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "verifWhatsapp" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CommandeExpress" ADD COLUMN     "assigneA" TEXT,
ADD COLUMN     "verifiee" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "FormulaireProduit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "produitId" TEXT NOT NULL,
    "formulaire" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FormulaireProduit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodeCommandeWhatsapp" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "essais" INTEGER NOT NULL DEFAULT 0,
    "expireAt" TIMESTAMP(3) NOT NULL,
    "utiliseAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodeCommandeWhatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnexionSheets" (
    "tenantId" TEXT NOT NULL,
    "jeton" TEXT NOT NULL,
    "email" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "colonnes" JSONB NOT NULL DEFAULT '[]',
    "secretRetour" TEXT NOT NULL,
    "erreur" TEXT,
    "synchroAt" TIMESTAMP(3),
    "verrouAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConnexionSheets_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "FeuilleReleasit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "spreadsheetId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "onglet" TEXT NOT NULL DEFAULT 'Commandes',
    "regle" JSONB NOT NULL,
    "entetes" JSONB NOT NULL DEFAULT '[]',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "erreur" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeuilleReleasit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneSheets" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "feuilleId" TEXT NOT NULL,
    "commandeExpressId" TEXT NOT NULL,
    "empreinte" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LigneSheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompteurService" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "jour" TEXT NOT NULL,
    "appels" INTEGER NOT NULL DEFAULT 0,
    "echecs" INTEGER NOT NULL DEFAULT 0,
    "quotas" INTEGER NOT NULL DEFAULT 0,
    "dureeMs" INTEGER NOT NULL DEFAULT 0,
    "unites" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "CompteurService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtatService" (
    "service" TEXT NOT NULL,
    "offre" TEXT,
    "prix" DOUBLE PRECISION,
    "devise" TEXT NOT NULL DEFAULT 'USD',
    "echeance" TIMESTAMP(3),
    "plafond" DOUBLE PRECISION,
    "releve" JSONB,
    "releveAt" TIMESTAMP(3),
    "tentativeAt" TIMESTAMP(3),
    "erreur" TEXT,
    "epuiseAt" TIMESTAMP(3),
    "niveau" INTEGER NOT NULL DEFAULT 0,
    "periode" TEXT,
    "rappelJours" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtatService_pkey" PRIMARY KEY ("service")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormulaireProduit_tenantId_produitId_key" ON "FormulaireProduit"("tenantId", "produitId");

-- CreateIndex
CREATE INDEX "CodeCommandeWhatsapp_tenantId_telephone_createdAt_idx" ON "CodeCommandeWhatsapp"("tenantId", "telephone", "createdAt");

-- CreateIndex
CREATE INDEX "FeuilleReleasit_tenantId_idx" ON "FeuilleReleasit"("tenantId");

-- CreateIndex
CREATE INDEX "LigneSheets_tenantId_idx" ON "LigneSheets"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "LigneSheets_feuilleId_commandeExpressId_key" ON "LigneSheets"("feuilleId", "commandeExpressId");

-- CreateIndex
CREATE INDEX "CompteurService_jour_idx" ON "CompteurService"("jour");

-- CreateIndex
CREATE UNIQUE INDEX "CompteurService_service_jour_key" ON "CompteurService"("service", "jour");
