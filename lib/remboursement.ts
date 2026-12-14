// Annulation et remboursement d'une commande — point de passage unique pour
// l'interface marchand, les retours (RMA), Stella et les agents.
//
// - libererCommande : défait ce qu'une commande avait engagé (stock, code promo,
//   commissions d'affiliation non versées). Appelée à l'annulation et au remboursement.
// - rembourserCommande : enregistre le remboursement d'une commande payée à la livraison
//   (l'argent n'est jamais passé par Axso, le marchand rend les espèces lui-même). La vente
//   sort du CA (paiementStatut = REMBOURSE) et les accès digitaux sont coupés (téléchargements
//   et formations exigent un paiement PAYE, les clés de licence sont révoquées).
//   Commande payée en ligne (pawaPay) : le client est remboursé sur son Mobile Money et la vente
//   sort des portefeuilles (marchand et commission Axso) : rembourserEnLigne.
import type { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { clientPawapay } from "./paiements/pawapay";
import { prisma } from "./prisma";
import { PAIEMENT } from "./commandes";
import { compterVentes, rendreStock } from "./stock";
import { notifierMarchand } from "./notifications-marchand";
import { notifierEtapeCommande } from "./notifications-commande";
import { formatMontant } from "./utils";
import { revoquerAccesCommande } from "./livraison-numerique";

type Tx = Prisma.TransactionClient;

export type Resultat<T = {}> = ({ ok: true } & T) | { ok: false; status: number; error: string };

/** Défait les engagements d'une commande. Idempotent (chaque étape l'est). */
export async function libererCommande(tx: Tx, p: { commandeId: string; motif: string; restock: boolean }) {
  if (p.restock) await rendreStock(tx, { commandeId: p.commandeId, motif: p.motif });

  // Commissions d'affiliation pas encore versées : rejetées. Une commission déjà
  // versée à l'affilié reste acquise (l'argent est parti).
  const commissions = await tx.commissionAffilie.findMany({ where: { commandeId: p.commandeId, statut: { in: ["pending", "approuvee"] } } });
  for (const c of commissions) {
    await tx.commissionAffilie.update({ where: { id: c.id }, data: { statut: "rejetee" } });
    await tx.affilie.update({
      where: { id: c.affilieId },
      data: { conversions: { decrement: 1 }, commissionTotal: { decrement: c.montantCommission }, commissionPending: { decrement: c.montantCommission } },
    });
  }

  // Accès numériques coupés (jetons, clés de licence, journal) : remboursement comme annulation.
  await revoquerAccesCommande(tx, p.commandeId);

  // Code promo rendu (une seule fois : le lien est retiré de la commande).
  const { codePromoId } = await tx.commande.findUniqueOrThrow({ where: { id: p.commandeId }, select: { codePromoId: true } });
  if (codePromoId) {
    await tx.codePromo.updateMany({ where: { id: codePromoId, utilisations: { gt: 0 } }, data: { utilisations: { decrement: 1 } } });
    await tx.commande.update({ where: { id: p.commandeId }, data: { codePromoId: null } });
  }
}

export async function rembourserCommande(p: {
  commandeId: string;
  tenantId: string;
  motif: string;
  /** La marchandise revient en stock (retour accepté, annulation avant envoi). */
  restock: boolean;
}): Promise<Resultat<{ montant: number }>> {
  const commande = await prisma.commande.findUnique({
    where: { id: p.commandeId },
    include: { tenant: { select: { nomBoutique: true, slug: true } } },
  });
  if (!commande || commande.tenantId !== p.tenantId) return { ok: false, status: 404, error: "Commande introuvable" };
  if (commande.paiementStatut === PAIEMENT.REMBOURSE) return { ok: true, montant: commande.montantTotal };
  // Ancienne commande payée en ligne : l'argent est chez l'ancien prestataire, Axso ne peut pas le rendre seul.
  if (commande.methodePaiement === "notchpay") {
    return { ok: false, status: 400, error: "Commande payée en ligne : le remboursement automatique n'est plus disponible. Contacte le support Axso pour rembourser ce client." };
  }
  if (commande.methodePaiement === "pawapay") return rembourserEnLigne(commande, p.restock);
  if (commande.paiementStatut !== PAIEMENT.PAYE) return { ok: false, status: 400, error: "Cette commande n'a pas été payée : rien à rembourser" };

  // Prise atomique : deux demandes simultanées ne remboursent jamais deux fois.
  const pris = await prisma.commande.updateMany({
    where: { id: commande.id, paiementStatut: PAIEMENT.PAYE },
    data: { paiementStatut: PAIEMENT.REMBOURSE },
  });
  if (pris.count === 0) return { ok: true, montant: commande.montantTotal };

  // Commande marquée remboursée : la suite ne doit jamais rester
  // à moitié faite. Chaque bloc est idempotent ou transactionnel, on le retente donc avant d'alerter.
  for (let essai = 1; ; essai++) {
    try {
      await prisma.$transaction(async (tx) => {
        await compterVentes(tx, commande.id, -1);
        await libererCommande(tx, { commandeId: commande.id, motif: `Remboursement #${commande.numero}`, restock: p.restock });
      });
      break;
    } catch (err) {
      if (essai < 3) continue;
      console.error("[remboursement] client remboursé mais mise à jour incomplète (portefeuille, stock ou licences)", commande.id, err);
      await notifierMarchand({
        tenantId: commande.tenantId, commandeId: commande.id, type: "commande_remboursee",
        titre: `Remboursement #${commande.numero} à vérifier`,
        message: "Le client a bien été remboursé, mais la mise à jour du portefeuille, du stock ou des licences a échoué. Contacte le support Axso.",
        lien: `/dashboard/commandes/${commande.id}`,
      }).catch(() => {});
      break;
    }
  }

  await notifierMarchand({
    tenantId: commande.tenantId,
    type: "commande_remboursee",
    titre: `Commande #${commande.numero} remboursée`,
    message: `Paiement à la livraison : rends ${formatMontant(commande.montantTotal, commande.devise)} au client en espèces.`,
    lien: `/dashboard/commandes/${commande.id}`,
    commandeId: commande.id,
  }).catch(() => {});
  // Client prévenu (WhatsApp, e-mail, SMS, push) ; le marchand, qui rembourse lui-même, l'est déjà ci-dessus.
  await notifierEtapeCommande({ commandeId: commande.id, etape: "remboursee", extra: { acteur: "marchand", especes: true } });

  return { ok: true, montant: commande.montantTotal };
}

/**
 * Commande payée par Mobile Money (pawaPay) : remboursement du client sur son numéro, puis la vente
 * sort du CA et des portefeuilles. Refus de l'opérateur : rien ne change (la commande n'est pas annulée).
 * Réponse perdue : la commande reste « refunding » et n'est jamais relancée à l'aveugle (support).
 */
async function rembourserEnLigne(commande: { id: string; numero: string; tenantId: string; paiementStatut: string; montantTotal: number; devise: string }, restock: boolean): Promise<Resultat<{ montant: number }>> {
  if (commande.paiementStatut === PAIEMENT.EN_REMBOURSEMENT) return { ok: false, status: 409, error: "Remboursement déjà demandé, en cours de vérification : contacte le support Axso avant toute nouvelle tentative." };
  if (commande.paiementStatut !== PAIEMENT.PAYE) return { ok: false, status: 400, error: "Cette commande n'a pas été payée : rien à rembourser" };
  const paiement = await prisma.paiementPawapay.findUnique({ where: { commandeId: commande.id } });
  const client = clientPawapay();
  if (paiement?.statut !== "paye" || !client) return { ok: false, status: 503, error: "Remboursement en ligne indisponible pour le moment : réessaie plus tard ou contacte le support Axso." };

  // Prise atomique : deux demandes simultanées ne remboursent jamais deux fois.
  const pris = await prisma.commande.updateMany({ where: { id: commande.id, paiementStatut: PAIEMENT.PAYE }, data: { paiementStatut: PAIEMENT.EN_REMBOURSEMENT } });
  if (!pris.count) return { ok: false, status: 409, error: "Remboursement déjà en cours" };
  const r = await client.rembourser({ refundId: randomUUID(), depositId: paiement.id, montant: paiement.montant, devise: paiement.devise }).catch(() => ({ accepte: null }));
  if (r.accepte === false) {
    await prisma.commande.update({ where: { id: commande.id }, data: { paiementStatut: PAIEMENT.PAYE } });
    return { ok: false, status: 422, error: `Remboursement refusé par l'opérateur Mobile Money (${"motif" in r ? r.motif : "refus"}). La commande n'est pas annulée.` };
  }
  if (r.accepte === null) {
    console.error("[remboursement] pawaPay sans réponse claire", commande.id, paiement.id);
    return { ok: false, status: 502, error: "Le remboursement a été envoyé sans réponse claire de l'opérateur : il est peut-être déjà fait. Contacte le support Axso avant toute nouvelle tentative." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.commande.update({ where: { id: commande.id }, data: { paiementStatut: PAIEMENT.REMBOURSE } });
    await tx.paiementPawapay.update({ where: { id: paiement.id }, data: { statut: "rembourse" } });
    await compterVentes(tx, commande.id, -1);
    await libererCommande(tx, { commandeId: commande.id, motif: `Remboursement #${commande.numero}`, restock });
    // Part du marchand et commission Axso retirées des portefeuilles ; la vente sort du séquestre.
    const commission = await tx.commission.findUnique({ where: { commandeId: commande.id }, select: { montantCommission: true } });
    await tx.commission.updateMany({ where: { commandeId: commande.id }, data: { statut: "remboursee" } });
    const ecritures = await tx.walletTransaction.findMany({ where: { commandeId: commande.id, type: { in: ["CREDIT", "COMMISSION"] }, reference: `pawapay:${paiement.id}` } });
    for (const e of ecritures) {
      await tx.wallet.update({ where: { id: e.walletId }, data: { solde: { decrement: e.montant }, totalRecu: { decrement: e.montant }, totalCommission: { decrement: e.type === "COMMISSION" ? e.montant : commission?.montantCommission ?? 0 } } });
      await tx.walletTransaction.create({ data: { walletId: e.walletId, type: "REMBOURSEMENT", montant: -e.montant, devise: e.devise, commandeId: commande.id, reference: `remboursement:${e.id}`, description: `Remboursement client #${commande.numero}` } });
      if (e.type === "CREDIT") await tx.walletTransaction.update({ where: { id: e.id }, data: { disponibleLe: null } });
    }
  });
  await notifierMarchand({
    tenantId: commande.tenantId, type: "commande_remboursee", commandeId: commande.id, lien: `/dashboard/commandes/${commande.id}`,
    titre: `Commande #${commande.numero} remboursée`,
    message: `Le client a été remboursé de ${formatMontant(commande.montantTotal, commande.devise)} sur son Mobile Money. La vente est retirée de votre portefeuille.`,
  }).catch(() => {});
  await notifierEtapeCommande({ commandeId: commande.id, etape: "remboursee", extra: { acteur: "systeme", especes: false } });
  return { ok: true, montant: commande.montantTotal };
}

// ─── Retours (RMA) — interface, Stella et agents ───────────────────────────────

/** Ouvre un retour sur une commande de la boutique (statut de la commande inchangé). */
export async function creerRetour(p: {
  tenantId: string;
  commande: string; // id ou numéro
  raison: string;
  description?: string | null;
  type?: "remboursement" | "echange" | "avoir";
  preuveUrls?: string[];
}): Promise<Resultat<{ retour: { id: string }; numero: string }>> {
  const commande = await prisma.commande.findFirst({
    where: { tenantId: p.tenantId, OR: [{ id: p.commande }, { numero: { equals: p.commande, mode: "insensitive" } }] },
    select: { id: true, numero: true, statut: true, clientNom: true, clientEmail: true, montantTotal: true },
  });
  if (!commande) return { ok: false, status: 404, error: `Commande introuvable : « ${p.commande} »` };
  if (commande.statut !== "livree") {
    return { ok: false, status: 400, error: `La commande ${commande.numero} n'est pas livrée (${commande.statut}) : annule-la plutôt que d'ouvrir un retour.` };
  }
  const retour = await prisma.retourRMA.create({
    data: {
      tenantId: p.tenantId, commandeId: commande.id, clientNom: commande.clientNom, clientEmail: commande.clientEmail,
      raison: p.raison, description: p.description ?? null, type: p.type ?? "remboursement",
      montant: commande.montantTotal, preuveUrls: p.preuveUrls ?? [],
    },
  });
  return { ok: true, retour, numero: commande.numero };
}

/**
 * Fait avancer un retour. Accepter un retour « remboursement » rembourse la
 * commande en entier (argent, stock, accès digitaux) : si le remboursement
 * échoue, le retour n'est pas accepté.
 */
export async function mettreAJourRetour(p: {
  tenantId: string;
  retourId: string;
  statut?: string;
  notes?: string | null;
}): Promise<Resultat<{ retour: { id: string; statut: string; type: string } }>> {
  const existant = await prisma.retourRMA.findFirst({ where: { id: p.retourId, tenantId: p.tenantId } });
  if (!existant) return { ok: false, status: 404, error: "Retour introuvable" };
  // Un remboursement effectué ne se défait pas : le retour ne peut plus qu'être clos.
  if (existant.statut === "accepte" && existant.type === "remboursement" && p.statut && !["accepte", "clos"].includes(p.statut)) {
    return { ok: false, status: 400, error: "Ce retour a déjà été remboursé : il ne peut plus qu'être clos" };
  }

  if (p.statut === "accepte" && existant.statut !== "accepte" && existant.type === "remboursement") {
    const r = await rembourserCommande({ commandeId: existant.commandeId, tenantId: p.tenantId, motif: `Retour accepté : ${existant.raison}`, restock: true });
    if (!r.ok) return r;
  }

  const retour = await prisma.retourRMA.update({
    where: { id: existant.id },
    data: { ...(p.statut ? { statut: p.statut } : {}), ...(p.notes !== undefined ? { notes: p.notes } : {}) },
  });
  return { ok: true, retour };
}
