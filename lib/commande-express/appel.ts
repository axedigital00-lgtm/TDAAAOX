// Enregistre le résultat d'un appel de confirmation et répercute la décision sur la commande, par le
// cycle de livraison habituel. Partagé par le centre de confirmation et le retour de Google Sheets.
import { prisma } from "@/lib/prisma";
import { changerStatutCommande } from "@/lib/cycle-livraison";
import { apresAppel, statutCommandePour, type Appel } from "./confirmation";

export async function enregistrerAppel(p: { tenantId: string; ficheId: string; appel: Appel; agent: { id: string | null; nom: string | null } }) {
  const fiche = await prisma.commandeExpress.findFirst({ where: { id: p.ficheId, tenantId: p.tenantId } });
  if (!fiche?.commandeId) return { ok: false as const, status: 404, error: "Commande introuvable" };
  const commande = await prisma.commande.findFirst({ where: { id: fiche.commandeId, tenantId: p.tenantId }, select: { id: true, statut: true } });
  if (!commande) return { ok: false as const, status: 404, error: "Commande introuvable" };

  const etat = apresAppel(fiche, p.appel);
  await prisma.$transaction([
    prisma.appelConfirmation.create({ data: { tenantId: p.tenantId, commandeExpressId: fiche.id, agentId: p.agent.id, agentNom: p.agent.nom, resultat: p.appel.resultat, note: p.appel.note, rappelA: p.appel.rappelA } }),
    prisma.commandeExpress.update({ where: { id: fiche.id }, data: { ...etat, agentId: p.agent.id ?? fiche.agentId, ...(p.appel.note && { noteConfirmation: p.appel.note }) } }),
  ]);
  // La décision de l'appel fait foi ; si la commande ne peut plus changer (déjà expédiée…), on le signale.
  const statut = statutCommandePour(p.appel.resultat, commande.statut);
  let avertissement: string | null = null;
  if (statut) {
    const r = await changerStatutCommande({ commandeId: commande.id, statut, echecRaison: p.appel.note ?? null, acteur: { type: "marchand", tenantId: p.tenantId, source: "interface" } });
    if (!r.ok) avertissement = r.error;
  }
  return { ok: true as const, ficheId: fiche.id, statutConfirmation: etat.statutConfirmation, tentatives: etat.tentatives, statutCommande: statut ?? commande.statut, avertissement };
}
