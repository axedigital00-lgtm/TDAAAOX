// Chiffre d'affaires du marchand, lu en base : une seule définition pour les tableaux de bord, Stella,
// les objectifs, les badges et les exports (caMarchand, lib/commandes.ts).
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { CHAMPS_CA, METHODES_EN_LIGNE, PAIEMENT, caMarchand } from "./commandes";

export const sommeCA = (l: Parameters<typeof caMarchand>[0][]) => Math.round(l.reduce((s, c) => s + caMarchand(c), 0) * 100) / 100;

/** Ventes payées correspondant au filtre : prix des produits, sans livraison ni majoration Axso.
 *  ponytail: lit les lignes ; passer en SQL si une boutique dépasse ~50 000 commandes. */
export async function chiffreAffaires(where: Prisma.CommandeWhereInput): Promise<{ ca: number; nb: number }> {
  const l = await prisma.commande.findMany({ where: { ...where, paiementStatut: PAIEMENT.PAYE }, select: CHAMPS_CA });
  return { ca: sommeCA(l), nb: l.length };
}

/** Retenues réelles sur la part du marchand : 13 % du numérique et commissions de ses affiliés. La majoration de 10 % du physique est payée par le client, en plus de son prix. */
export async function commissionPrelevee(where: Prisma.CommandeWhereInput): Promise<number> {
  const payees = { ...where, paiementStatut: PAIEMENT.PAYE };
  const viaAffilie = await prisma.commande.findMany({ where: { ...payees, codeAffiliation: { not: null } }, select: { id: true } });
  const [axso, affilies] = await Promise.all([
    prisma.commission.aggregate({ where: { statut: "captured", commande: { ...payees, tauxCommission: 0, methodePaiement: { in: METHODES_EN_LIGNE } } }, _sum: { montantCommission: true } }),
    prisma.commissionAffilie.aggregate({ where: { statut: { not: "rejetee" }, commandeId: { in: viaAffilie.map((c) => c.id) } }, _sum: { montantCommission: true } }),
  ]);
  return (axso._sum.montantCommission ?? 0) + (affilies._sum.montantCommission ?? 0);
}

/** Espèces encaissées par les livreurs et pas encore remises, part du livreur déduite (même calcul que la page Encaissements). */
export async function especesARemettre(where: Prisma.CommandeWhereInput) {
  const cmds = await prisma.commande.findMany({ where: { ...where, methodePaiement: { in: ["whatsapp_cod", "direct_cod"] }, statut: "livree", codRemis: false }, select: { id: true, livreurId: true, montantTotal: true } });
  const gains = new Map((await prisma.gainLivreur.findMany({ where: { commandeId: { in: cmds.map((c) => c.id) } }, select: { commandeId: true, montant: true } })).map((g) => [g.commandeId, g.montant]));
  const parLivreur = new Map<string | null, number>();
  let total = 0;
  for (const c of cmds) {
    const du = Math.max(0, Math.round((c.montantTotal - (gains.get(c.id) ?? 0)) * 100) / 100);
    total += du;
    parLivreur.set(c.livreurId, (parLivreur.get(c.livreurId) ?? 0) + du);
  }
  return { total, nb: cmds.length, parLivreur };
}
