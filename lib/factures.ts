// Facture d'une commande, enregistrée dans Axso avec son numéro (FAC-année-rang-suffixe) :
// émise automatiquement au paiement en ligne ou à la livraison, envoyée au client avec le
// lien pour la télécharger (/facture/[trackingToken]) et gardée dans son espace « Mon compte ».
import { prisma } from "@/lib/prisma";
import { PAIEMENT } from "@/lib/commandes";
import { genererNumeroFacture } from "@/lib/utils";
import { avecRepriseCollision } from "@/lib/pos/idempotence";

/** Crée la facture de la commande si elle n'existe pas encore (idempotent) ; la passe à « payée » quand la commande l'est. */
export async function emettreFacture(commandeId: string) {
  const commande = await prisma.commande.findUnique({
    where: { id: commandeId },
    include: { lignes: true, facture: true, tenant: { select: { tauxTVA: true } } },
  });
  if (!commande) return null;
  const statut = commande.paiementStatut === PAIEMENT.PAYE ? "payee" : "emise";
  if (commande.facture) {
    if (commande.facture.statut === "emise" && statut === "payee") {
      return prisma.facture.update({ where: { id: commande.facture.id }, data: { statut } });
    }
    return commande.facture;
  }

  const tauxTVA = commande.tenant.tauxTVA ?? 0;
  const ht = (ttc: number) => (tauxTVA > 0 ? ttc / (1 + tauxTVA) : ttc);
  const produits = commande.montantSousTotal - commande.montantReduction; // une remise réduit aussi la TVA
  const montantHT = ht(produits);
  try {
    const rang = (await prisma.facture.count({ where: { tenantId: commande.tenantId } })) + 1;
    return await avecRepriseCollision(() => prisma.facture.create({
      data: {
        tenantId: commande.tenantId, commandeId, numero: genererNumeroFacture(rang),
        clientNom: commande.clientNom, clientEmail: commande.clientEmail ?? "", clientAdresse: commande.adresseLivraison,
        lignes: commande.lignes.map((l) => ({ nom: l.nom, quantite: l.quantite, prixHT: ht(l.prix), tauxTVA, prixTTC: l.prix, variante: l.variante ?? null })),
        montantHT, tauxTVA, montantTVA: produits - montantHT,
        montantTTC: commande.montantTotal, devise: commande.devise, statut,
      },
    }));
  } catch (e) {
    // Émise en même temps ailleurs (commandeId unique) : on renvoie celle-là.
    const deja = await prisma.facture.findUnique({ where: { commandeId } });
    if (deja) return deja;
    throw e;
  }
}
