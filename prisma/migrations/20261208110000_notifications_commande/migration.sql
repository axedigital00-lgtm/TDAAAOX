-- Notifications de commande à chaque étape : journal d'idempotence et abonnements push des
-- clients depuis la page de suivi (sans compte). Ajout seulement.
-- CreateTable
CREATE TABLE "AbonnementSuivi" (
    "id" TEXT NOT NULL,
    "commandeId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "chemin" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbonnementSuivi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationEnvoyee" (
    "id" TEXT NOT NULL,
    "commandeId" TEXT NOT NULL,
    "etape" TEXT NOT NULL,
    "destinataire" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationEnvoyee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AbonnementSuivi_endpoint_commandeId_key" ON "AbonnementSuivi"("endpoint", "commandeId");
CREATE INDEX "AbonnementSuivi_commandeId_idx" ON "AbonnementSuivi"("commandeId");
CREATE UNIQUE INDEX "NotificationEnvoyee_cle_key" ON "NotificationEnvoyee"("cle");
CREATE INDEX "NotificationEnvoyee_commandeId_idx" ON "NotificationEnvoyee"("commandeId");
