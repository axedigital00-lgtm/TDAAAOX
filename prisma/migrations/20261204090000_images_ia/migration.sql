-- Images IA des boutiques : file des images et fiche de contexte (ajouts seulement).
-- CreateTable
CREATE TABLE "VisuelIa" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "consigne" TEXT NOT NULL,
    "sujet" TEXT NOT NULL DEFAULT '',
    "largeur" INTEGER NOT NULL DEFAULT 1024,
    "hauteur" INTEGER NOT NULL DEFAULT 1024,
    "statut" TEXT NOT NULL DEFAULT 'attente',
    "priorite" INTEGER NOT NULL DEFAULT 1,
    "url" TEXT,
    "aVerifier" BOOLEAN NOT NULL DEFAULT false,
    "garde" BOOLEAN NOT NULL DEFAULT false,
    "essais" INTEGER NOT NULL DEFAULT 0,
    "erreur" TEXT,
    "prochainEssaiAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verrouAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisuelIa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContexteBoutique" (
    "tenantId" TEXT NOT NULL,
    "fiche" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContexteBoutique_pkey" PRIMARY KEY ("tenantId")
);

-- CreateIndex
CREATE INDEX "VisuelIa_statut_prochainEssaiAt_idx" ON "VisuelIa"("statut", "prochainEssaiAt");

-- CreateIndex
CREATE UNIQUE INDEX "VisuelIa_tenantId_cle_key" ON "VisuelIa"("tenantId", "cle");

