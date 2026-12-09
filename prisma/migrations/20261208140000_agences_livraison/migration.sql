-- Agences de livraison (FournisseurLogistique type « societe ») : leurs livreurs et les courses que les boutiques leur confient.
-- Ajout seulement : deux colonnes facultatives, index et clés étrangères (SET NULL si l'agence est supprimée).

-- AlterTable
ALTER TABLE "Livreur" ADD COLUMN "agenceId" TEXT;
ALTER TABLE "Commande" ADD COLUMN "agenceId" TEXT;

-- CreateIndex
CREATE INDEX "Livreur_agenceId_idx" ON "Livreur"("agenceId");
CREATE INDEX "Commande_agenceId_idx" ON "Commande"("agenceId");

-- AddForeignKey
ALTER TABLE "Livreur" ADD CONSTRAINT "Livreur_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "FournisseurLogistique"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Commande" ADD CONSTRAINT "Commande_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "FournisseurLogistique"("id") ON DELETE SET NULL ON UPDATE CASCADE;
