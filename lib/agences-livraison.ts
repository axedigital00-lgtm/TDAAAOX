// Agences de livraison : une agence est une société du réseau logistique (FournisseurLogistique
// type « societe », compte rôle « transporteur », profil et documents sur /transporteur, validée
// par AXSO dans Admin › Logistique). Elle reçoit les courses que les boutiques lui confient
// (Commande.agenceId) et les assigne à ses livreurs (Livreur.agenceId) depuis l'espace /agence.
// Assignation : lib/cycle-livraison.ts (mêmes effets que pour un livreur choisi par la boutique).
import { prisma } from "@/lib/prisma";
import { pousserAgence, type MessagePush } from "@/lib/push";
import { notifierMarchand } from "@/lib/notifications-marchand";
import { assignerLivreurCommande, confierCommandeAgence } from "@/lib/cycle-livraison";
import { lireLivreurDefaut } from "@/lib/livraison-perimetre";

/** L'agence que ce compte gère (propriétaire ou membre de l'équipe), sinon null. */
export function agenceDuCompte(userId: string) {
  return prisma.fournisseurLogistique.findFirst({
    where: { type: "societe", OR: [{ proprietaireId: userId }, { membres: { some: { userId } } }] },
    select: { id: true, nom: true, slug: true, statutLegal: true, suspendu: true, motifSuspension: true, devise: true },
    orderBy: { createdAt: "asc" },
  });
}

/** Push vers l'espace /agence (au mieux, jamais bloquant). */
export const prevenirAgence = (agenceId: string, m: MessagePush) => pousserAgence(agenceId, { lien: "/agence", ...m });

/** Commande confirmée sans livreur : applique le choix par défaut du marchand (Tenant.parametresLivraison.livreurDefaut). */
export async function appliquerLivreurParDefaut(commandeId: string) {
  const c = await prisma.commande.findUnique({ where: { id: commandeId }, select: { tenantId: true, livreurId: true, agenceId: true, tenant: { select: { parametresLivraison: true } } } });
  if (!c || c.livreurId || c.agenceId) return;
  const d = lireLivreurDefaut(c.tenant.parametresLivraison);
  if (d.mode === "livreur") await assignerLivreurCommande({ commandeId, tenantId: c.tenantId, livreurId: d.livreurId, source: "axia" });
  else if (d.mode === "agence") await confierCommandeAgence({ commandeId, tenantId: c.tenantId, agenceId: d.agenceId });
}

/** L'agence rend une course qu'elle ne peut pas livrer : retirée à son livreur, la boutique reprend la main. */
export async function rendreCourse(agenceId: string, commandeId: string, motif?: string | null) {
  const c = await prisma.commande.findFirst({ where: { id: commandeId, agenceId }, select: { id: true, numero: true, tenantId: true, livreurId: true, statut: true, agence: { select: { nom: true } } } });
  if (!c) return { ok: false as const, status: 404, error: "Course introuvable" };
  if (["livree", "annulee"].includes(c.statut)) return { ok: false as const, status: 400, error: "Course déjà terminée" };
  if (c.livreurId) {
    const r = await assignerLivreurCommande({ commandeId, agenceId, livreurId: null, source: "agence" });
    if (!r.ok) return r;
  }
  await prisma.commande.updateMany({ where: { id: commandeId, agenceId }, data: { agenceId: null } });
  await notifierMarchand({
    tenantId: c.tenantId, type: "livraison_echec", commandeId,
    titre: `${c.agence?.nom ?? "L'agence"} a rendu la course #${c.numero}`,
    message: `Choisissez un autre livreur ou une autre agence.${motif ? ` Motif : ${motif.slice(0, 200)}` : ""}`,
    lien: `/dashboard/commandes/${commandeId}`,
  });
  return { ok: true as const };
}

/** Valider, suspendre ou réactiver un livreur de l'agence. */
export async function changerEtatLivreurAgence(agenceId: string, livreurId: string, action: "valider" | "suspendre") {
  const l = await prisma.livreur.findFirst({ where: { id: livreurId, agenceId, tenantId: null }, select: { id: true, valideAt: true } });
  if (!l) return false;
  await prisma.livreur.update({ where: { id: l.id }, data: action === "valider" ? { actif: true, valideAt: l.valideAt ?? new Date() } : { actif: false, valideAt: l.valideAt ?? new Date() } });
  return true;
}
