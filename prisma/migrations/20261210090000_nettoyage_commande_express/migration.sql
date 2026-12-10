-- Restes de l'ancien centre de confirmation Commande express (vérification WhatsApp, tourniquet d'agents) :
-- plus aucun code ne les lit ni ne les écrit. Vides en prod et en test au 10/12/2026.
ALTER TABLE "CommandeExpress" DROP COLUMN IF EXISTS "assigneA", DROP COLUMN IF EXISTS "verifiee";
ALTER TABLE "ReglagesCommandeExpress" DROP COLUMN IF EXISTS "confirmation", DROP COLUMN IF EXISTS "tour", DROP COLUMN IF EXISTS "verifWhatsapp";
DROP TABLE IF EXISTS "CodeCommandeWhatsapp";
DROP TABLE IF EXISTS "FormulaireProduit";
