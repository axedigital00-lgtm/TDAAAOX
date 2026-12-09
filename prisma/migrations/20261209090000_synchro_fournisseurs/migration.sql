-- Synchro prix & stock des fournisseurs dropshipping (règles de prix, CJdropshipping, flux CSV)
-- et historique des changements de coût. Ajout seulement : colonnes avec valeur par défaut, nouvelle table.
-- Prix automatique DÉSACTIVÉ par défaut : aucun prix existant ne change sans accord du marchand.

-- AlterTable
ALTER TABLE "Produit" ADD COLUMN "refFournisseur" TEXT,
ADD COLUMN "stockFournisseur" INTEGER,
ADD COLUMN "pauseFournisseur" TEXT,
ADD COLUMN "synchroFournisseurLe" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Fournisseur" ADD COLUMN "margeMode" TEXT NOT NULL DEFAULT 'pourcentage',
ADD COLUMN "margeFixe" DOUBLE PRECISION,
ADD COLUMN "paliersPrix" JSONB,
ADD COLUMN "arrondiPrix" TEXT,
ADD COLUMN "prixBarrePct" DOUBLE PRECISION,
ADD COLUMN "prixAuto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "stockAuto" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "actionRupture" TEXT NOT NULL DEFAULT 'stock0',
ADD COLUMN "margeMin" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "sourcePrix" TEXT NOT NULL DEFAULT 'manuel',
ADD COLUMN "fluxUrl" TEXT,
ADD COLUMN "deviseCout" TEXT,
ADD COLUMN "cjCle" TEXT,
ADD COLUMN "cjJetons" TEXT,
ADD COLUMN "synchroLe" TIMESTAMP(3),
ADD COLUMN "synchroErreur" TEXT;

-- CreateTable
CREATE TABLE "ChangementCoutFournisseur" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fournisseurId" TEXT NOT NULL,
    "produitId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ancienCout" DOUBLE PRECISION,
    "nouveauCout" DOUBLE PRECISION NOT NULL,
    "ancienStock" INTEGER,
    "nouveauStock" INTEGER,
    "prixActuel" DOUBLE PRECISION NOT NULL,
    "prixPropose" DOUBLE PRECISION NOT NULL,
    "prixComparePropose" DOUBLE PRECISION,
    "marge" DOUBLE PRECISION NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'en_attente',
    "traiteLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangementCoutFournisseur_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChangementCoutFournisseur_tenantId_statut_idx" ON "ChangementCoutFournisseur"("tenantId", "statut");
CREATE INDEX "ChangementCoutFournisseur_produitId_idx" ON "ChangementCoutFournisseur"("produitId");

-- AddForeignKey
ALTER TABLE "ChangementCoutFournisseur" ADD CONSTRAINT "ChangementCoutFournisseur_fournisseurId_fkey" FOREIGN KEY ("fournisseurId") REFERENCES "Fournisseur"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChangementCoutFournisseur" ADD CONSTRAINT "ChangementCoutFournisseur_produitId_fkey" FOREIGN KEY ("produitId") REFERENCES "Produit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
