-- Case « Suivre le stock » : false = quantité facultative, produit toujours en vente. Ajout seulement.
-- AlterTable
ALTER TABLE "Produit" ADD COLUMN     "suivreStock" BOOLEAN NOT NULL DEFAULT true;
