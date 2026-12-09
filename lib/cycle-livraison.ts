// Cycle de livraison d'une commande : changement de statut et assignation d'un
// livreur. Point de passage unique pour l'interface (marchand et livreur), Stella,
// les agents IA et les actions autorisées depuis la bulle Stella — mêmes contrôles
// (transitions, code de remise, périmètre des livreurs, quota) et mêmes effets
// (WhatsApp, notifications, commission, analytics) quel que soit l'acteur.
import { randomBytes, randomInt } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { TRANSITIONS_VALIDES, livraisonStatutPour } from "@/lib/commandes";
import { quotaCommandesAtteint } from "@/lib/abonnement";
import { notifierMarchand } from "@/lib/notifications-marchand";
import { envoyerEtapeCommande, type EtapeCommande } from "@/lib/notifications-commande";
import { PAIEMENT, paiementEnLigneNonRecu, payeeALaLivraison } from "@/lib/commandes";
import { compterVentes } from "@/lib/stock";
import { libererCommande, rembourserCommande } from "@/lib/remboursement";
import { publier } from "@/lib/controle-ia/evenements";
import { enregistrerGainCourse } from "@/lib/gains-livreur";
import { deciderCodeLivraison, refusApresEssai, type ActeurCode } from "@/lib/livraison-code";
import { agenceAcceptable, assignableParAgence, assignableParBoutique } from "@/lib/livraison-perimetre";

// "interface" : le marchand a cliqué lui-même, il reçoit le lien WhatsApp de secours dans la réponse.
// "axia" : action de Stella (directe ou autorisée dans la bulle), le lien de secours part dans ses notifications.
// "lien" : livreur sans compte, avec le lien de la course (QR montré par le marchand) — mêmes droits que l'appli livreur.
export type Acteur =
  | { type: "livreur"; userId: string }
  | { type: "lien"; token: string }
  | { type: "marchand"; tenantId: string; source: "interface" | "axia" };

export type Resultat<T = {}> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string; code?: string };

const QUOTA_ATTEINT = { ok: false as const, status: 403, code: "quota_atteint", error: "Quota de commandes du Palier 0 atteint ce mois-ci — passez à un palier supérieur pour continuer à gérer vos commandes." };


// Trace d'une livraison confirmée sans code (motif) : lue par la chronologie de la fiche commande.
export const TYPE_LIVREE_SANS_CODE = "livraison_sans_code";

// Statut de commande → étape de la matrice des notifications (lib/notifications-commande.ts).
const ETAPE_STATUT: Record<string, EtapeCommande> = {
  confirmee: "confirmee", en_preparation: "en_preparation", expediee: "en_livraison",
  livree: "livree", tentative_echouee: "tentative_echouee", annulee: "annulee",
};

export async function changerStatutCommande(p: {
  commandeId: string;
  statut: string;
  acteur: Acteur;
  echecRaison?: string | null;
  code?: string | null;
  // Après MAX_ESSAIS_CODE codes faux : motif du marchand (interface seulement) pour confirmer sans code.
  motifSansCode?: string | null;
}): Promise<Resultat<{ statut: string; numero: string; envoyeAuto: boolean; whatsappUrl: string | null }>> {
  const { commandeId: id, statut, acteur } = p;
  const commande = await prisma.commande.findUnique({
    where: { id },
    include: { commission: true, tenant: { select: { slug: true, nomBoutique: true } } },
  });
  if (!commande) return { ok: false, status: 404, error: "Commande introuvable" };

  const parLivreur = acteur.type === "livreur" || acteur.type === "lien";
  if (parLivreur && !["expediee", "livree", "tentative_echouee"].includes(statut)) {
    return { ok: false, status: 403, error: "Le livreur peut seulement démarrer la livraison, marquer comme livré ou signaler un échec" };
  }
  if (acteur.type === "lien") {
    // Lien remplacé au changement de livreur (assignerLivreurCommande) : l'ancien ne vaut plus rien.
    if (!commande.livreurToken || commande.livreurToken !== acteur.token) return { ok: false, status: 403, error: "Lien de livraison invalide" };
  } else if (acteur.type === "livreur") {
    // Pas de filtre tenantId : un livreur plateforme (tenantId null) assigné
    // doit pouvoir faire avancer la commande ; l'assignation suffit.
    const livreur = await prisma.livreur.findFirst({ where: { userId: acteur.userId }, select: { id: true, actif: true } });
    if (!livreur || commande.livreurId !== livreur.id) return { ok: false, status: 403, error: "Accès refusé" };
    if (!livreur.actif) return { ok: false, status: 403, error: "Compte livreur suspendu ou en attente de validation : la boutique termine la livraison" };
  } else if (commande.tenantId !== acteur.tenantId) {
    return { ok: false, status: 404, error: "Commande introuvable" };
  }

  // Le quota ne bloque jamais ce qui protège le client ou clôt une course : annuler (et rembourser), livrer, signaler un échec.
  // Ni le départ d'un livreur : la commande est déjà acceptée, et le quota du marchand ne le concerne pas.
  const horsQuota = ["annulee", "livree", "tentative_echouee"].includes(statut) || (parLivreur && statut === "expediee");
  if (!horsQuota && await quotaCommandesAtteint(commande.tenantId)) return QUOTA_ATTEINT;

  if (!(TRANSITIONS_VALIDES[commande.statut] || []).includes(statut)) {
    return { ok: false, status: 400, error: `Transition invalide : ${commande.statut} → ${statut}` };
  }
  // Ancienne commande à payer en ligne jamais payée : rien ne part (sinon elle serait livrée,
  // puis marquée payée, sans argent reçu). Seule l'annulation reste possible.
  if (statut !== "annulee" && paiementEnLigneNonRecu(commande)) {
    return { ok: false, status: 409, code: "paiement_non_recu", error: "Paiement en ligne non reçu : la commande ne peut pas avancer tant que le client n'a pas payé. Annule-la si elle ne sera pas payée." };
  }

  // Preuve de remise (lib/livraison-code.ts) : personne, marchand et Stella compris, ne livre sans le code
  // que seul le client a reçu (saisi ou scanné). Après 5 codes faux, seul le marchand depuis l'interface,
  // avec un motif. Les commandes parties avant l'ajout du code n'en ont pas.
  let sansCode = false;
  if (statut === "livree") {
    const acteurCode: ActeurCode = parLivreur ? "livreur" : acteur.type === "marchand" && acteur.source === "interface" ? "marchand_interface" : "marchand_axia";
    const d = deciderCodeLivraison({ attendu: commande.codeLivraison, essais: commande.codeEssais, code: p.code, motif: p.motifSansCode, acteur: acteurCode });
    if (d.issue === "refuse") return { ok: false, status: d.status, code: d.code, error: d.error };
    if (d.issue === "incorrect") {
      const { codeEssais } = await prisma.commande.update({ where: { id }, data: { codeEssais: { increment: 1 } }, select: { codeEssais: true } });
      const r = refusApresEssai(codeEssais, acteurCode);
      return { ok: false, status: r.status, code: r.code, error: r.error };
    }
    sansCode = d.force;
  }

  // Annuler une commande déjà payée, c'est d'abord la rembourser : si le
  // remboursement échoue, la commande n'est pas annulée. La marchandise n'est pas
  // encore livrée (annulee n'est possible qu'avant), elle revient donc en stock.
  const aRembourser = statut === "annulee" && (commande.paiementStatut === PAIEMENT.PAYE || commande.paiementStatut === PAIEMENT.EN_REMBOURSEMENT);
  if (aRembourser) {
    const r = await rembourserCommande({ commandeId: id, tenantId: commande.tenantId, motif: `Annulation #${commande.numero}`, restock: true });
    if (!r.ok) return r;
  }

  // Même code sur toutes les tentatives : le client garde celui reçu au premier départ.
  const codeLivraison = statut === "expediee"
    ? commande.codeLivraison ?? String(randomInt(0, 10000)).padStart(4, "0")
    : commande.codeLivraison;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Encaissé à la livraison (COD…) : jamais une commande à payer en ligne.
  const encaisseeALaLivraison = statut === "livree" && payeeALaLivraison(commande);
  // dejaCommission : livraison déjà traitée (analytics déjà enregistrée)
  const dejaCommission = commande.commission?.statut === "captured";

  const applique = await prisma.$transaction(async (tx) => {
    // Conditionnel sur le statut lu : deux clics simultanés (ou livreur + marchand)
    // ne comptent pas deux fois la vente ni l'analytics.
    const { count } = await tx.commande.updateMany({
      // …et sur le paiement lu : un paiement confirmé entre-temps n'est jamais annulé sans remboursement.
      where: { id, statut: commande.statut, ...(aRembourser ? {} : { paiementStatut: commande.paiementStatut }) },
      data: {
        statut,
        livraisonStatut: livraisonStatutPour(statut),
        ...(statut === "expediee" ? { expedieeAt: now, codeLivraison } : {}),
        // Écran de course (/livreur/[token]) : le marchand qui livre lui-même en a besoin dès le départ.
        ...(statut === "expediee" && !commande.livreurToken ? { livreurToken: randomBytes(20).toString("hex") } : {}),
        ...(statut === "livree" ? { livreeAt: now } : {}),
        // COD : marquer le paiement complété à la livraison
        ...(encaisseeALaLivraison ? { paiementStatut: PAIEMENT.PAYE } : {}),
        ...(statut === "tentative_echouee" ? { echecRaison: p.echecRaison || null, echecCount: { increment: 1 } } : {}),
        updatedAt: now,
      },
    });
    if (!count) return false;

    // Annulation : stock, code promo et commissions d'affiliation libérés.
    if (statut === "annulee") {
      await libererCommande(tx, { commandeId: id, motif: `Annulation #${commande.numero}`, restock: true });
    }

    if (statut === "livree") {
      // Paiement à la livraison : la vente est acquise maintenant.
      if (encaisseeALaLivraison) await compterVentes(tx, id, 1);
      if (commande.commission && commande.commission.statut !== "captured") {
        await tx.commission.update({ where: { commandeId: id }, data: { statut: "captured", capturedAt: now } });
      }
      // Vente comptée dans le CA à la livraison confirmée (garde dejaCommission contre les doublons)
      if (!dejaCommission) {
        await tx.analytics.create({
          data: { tenantId: commande.tenantId, type: "purchase", date: today, valeur: commande.montantTotal / 10000, metadata: { commandeId: id, source: "marchand_livree" } },
        });
      }
      // Rémunération du livreur (lib/gains-livreur.ts) : dans la transaction, une seule fois par commande.
      await enregistrerGainCourse(tx, commande);
    }
    return true;
  });
  if (!applique) return { ok: false, status: 409, error: "La commande a changé entre-temps : rechargez la page" };

  // Bus AXSO CONTROL (automatisations, webhooks) : livrée, et payée si le paiement se faisait à la livraison.
  if (statut === "livree") for (const type of encaisseeALaLivraison ? (["order.fulfilled", "order.paid"] as const) : (["order.fulfilled"] as const)) publier(commande.tenantId, type, { commandeId: id, numero: commande.numero, montant: commande.montantTotal, devise: commande.devise, methode: commande.methodePaiement });

  // Journal (chronologie de la fiche commande) + alerte : livraison confirmée sans code par le marchand.
  if (sansCode) {
    await notifierMarchand({
      tenantId: commande.tenantId,
      type: TYPE_LIVREE_SANS_CODE,
      titre: `Commande #${commande.numero} confirmée livrée sans code`,
      message: `Motif : ${String(p.motifSansCode).trim().slice(0, 300)}`,
      lien: `/dashboard/commandes/${id}`,
      commandeId: id,
    });
  }

  // Client, marchand (si l'étape ne vient pas de lui) et livreur (annulation) : matrice unique.
  // Pas de crédit wallet pour les commandes COD : le client paie le marchand directement (lib/wallet.ts).
  const interfaceMarchand = acteur.type === "marchand" && acteur.source === "interface";
  const envoi = ETAPE_STATUT[statut]
    ? await envoyerEtapeCommande({ commandeId: id, etape: ETAPE_STATUT[statut], extra: { acteur: parLivreur ? "livreur" : "marchand", raison: p.echecRaison, secours: interfaceMarchand ? "retour" : "relais" } })
    : null;
  const envoyeAuto = !!envoi?.clientWhatsappEnvoye, whatsappUrl = envoi?.whatsappClientUrl ?? null;

  // Confirmée sans livreur ni agence : réglage par défaut du marchand (« je livre moi-même » = rien).
  if (statut === "confirmee" && !commande.livreurId && !commande.agenceId) {
    await import("@/lib/agences-livraison").then((m) => m.appliquerLivreurParDefaut(id)).catch((e) => console.error("[livraison] livreur par défaut", e?.message));
  }

  return { ok: true, statut, numero: commande.numero, envoyeAuto, whatsappUrl: interfaceMarchand ? whatsappUrl : null };
}

export async function assignerLivreurCommande(p: {
  commandeId: string;
  // Qui assigne : la boutique de la commande (marchand, Stella), ou l'agence à qui elle a confié la course.
  tenantId?: string | null;
  agenceId?: string | null;
  livreurId: string | null;
  source: "interface" | "axia" | "agence";
}): Promise<Resultat<{ numero: string; livreurNom: string | null; whatsappLivreurUrl: string | null; whatsappClientUrl: string | null }>> {
  const commande = await prisma.commande.findUnique({
    where: { id: p.commandeId },
    include: { tenant: { select: { nomBoutique: true, slug: true } } },
  });
  const parAgence = !!p.agenceId;
  if (!commande || (parAgence ? commande.agenceId !== p.agenceId : commande.tenantId !== p.tenantId)) return { ok: false, status: 404, error: "Commande introuvable" };
  if (await quotaCommandesAtteint(commande.tenantId)) return QUOTA_ATTEINT;
  if (["livree", "annulee"].includes(commande.statut)) {
    return { ok: false, status: 400, error: "Commande déjà livrée ou annulée : impossible de changer de livreur" };
  }

  let livreur: { id: string; nom: string; telephone: string } | null = null;
  if (p.livreurId) {
    // Périmètre (lib/livraison-perimetre.ts) : la boutique → ses livreurs et les indépendants validés ;
    // l'agence → ses livreurs. Jamais le livreur privé d'une autre boutique ni celui d'une agence en direct.
    const l = await prisma.livreur.findUnique({ where: { id: p.livreurId }, select: { id: true, nom: true, telephone: true, tenantId: true, agenceId: true, actif: true } });
    if (!l || !(parAgence ? assignableParAgence(l, p.agenceId!) : assignableParBoutique(l, commande.tenantId))) {
      return { ok: false, status: 404, error: parAgence ? "Livreur introuvable, suspendu ou hors de votre agence" : "Livreur introuvable, inactif ou rattaché à une autre boutique" };
    }
    livreur = { id: l.id, nom: l.nom, telephone: l.telephone };
  }

  // Nouveau livreur (ou retrait) : nouveau lien livreur, l'ancien cesse de fonctionner.
  // Le marchand qui choisit lui-même reprend la course à l'agence (prévenue).
  const changement = (livreur?.id ?? null) !== commande.livreurId;
  const repriseAgence = !parAgence && commande.agenceId;
  await prisma.commande.update({
    where: { id: commande.id },
    data: {
      livreurId: livreur?.id ?? null, livreurNom: livreur?.nom ?? null, livreurTelephone: livreur?.telephone ?? null,
      ...(repriseAgence ? { agenceId: null } : {}),
      ...(changement && commande.livreurToken ? { livreurToken: randomBytes(20).toString("hex"), livreurPosition: Prisma.DbNull } : {}),
    },
  });
  if (repriseAgence) await import("@/lib/agences-livraison").then((m) => m.prevenirAgence(commande.agenceId!, { titre: `Course #${commande.numero} reprise`, message: `${commande.tenant.nomBoutique} livre cette commande autrement : ne l'assignez plus.`, type: "course_retiree" })).catch(() => {});

  // Ancien livreur prévenu (course retirée) ; client prévenu du retrait seulement s'il n'y a pas de remplaçant,
  // sinon il reçoit « X livrera votre commande ». Liens de secours dans la réponse si le marchand a cliqué.
  const secours = p.source === "interface" ? "retour" as const : "relais" as const;
  const acteur = parAgence ? "agence" as const : "marchand" as const;
  if (changement && commande.livreurId) {
    await envoyerEtapeCommande({ commandeId: commande.id, etape: "livreur_retire", extra: { acteur, livreurId: commande.livreurId, remplace: !!livreur, secours } });
  }
  let whatsappLivreurUrl: string | null = null;
  let whatsappClientUrl: string | null = null;
  if (livreur && changement) {
    const envoi = await envoyerEtapeCommande({ commandeId: commande.id, etape: "livreur_assigne", extra: { acteur, secours } });
    whatsappLivreurUrl = envoi.whatsappLivreurUrl;
    whatsappClientUrl = envoi.whatsappClientUrl;
  }

  return { ok: true, numero: commande.numero, livreurNom: livreur?.nom ?? null, whatsappLivreurUrl, whatsappClientUrl };
}

/**
 * La boutique confie la course à une agence de livraison : l'agence choisira le livreur parmi les siens
 * (assignerLivreurCommande avec agenceId). Le livreur déjà assigné est retiré (nouveau lien, prévenu) ;
 * le client garde le même suivi, le même code et les mêmes notifications à l'assignation par l'agence.
 */
export async function confierCommandeAgence(p: { commandeId: string; tenantId: string; agenceId: string }): Promise<Resultat<{ numero: string; agenceNom: string }>> {
  const commande = await prisma.commande.findUnique({ where: { id: p.commandeId }, include: { tenant: { select: { nomBoutique: true } } } });
  if (!commande || commande.tenantId !== p.tenantId) return { ok: false, status: 404, error: "Commande introuvable" };
  if (await quotaCommandesAtteint(commande.tenantId)) return QUOTA_ATTEINT;
  if (["livree", "annulee"].includes(commande.statut)) return { ok: false, status: 400, error: "Commande déjà livrée ou annulée : impossible de changer de livreur" };
  const agence = await prisma.fournisseurLogistique.findUnique({ where: { id: p.agenceId }, select: { id: true, nom: true, type: true, statutLegal: true, suspendu: true } });
  if (!agence || !agenceAcceptable(agence)) return { ok: false, status: 404, error: "Agence introuvable, non vérifiée ou suspendue" };
  if (commande.agenceId === agence.id) return { ok: true, numero: commande.numero, agenceNom: agence.nom };

  await prisma.commande.update({
    where: { id: commande.id },
    data: {
      agenceId: agence.id, livreurId: null, livreurNom: null, livreurTelephone: null,
      ...(commande.livreurId && commande.livreurToken ? { livreurToken: randomBytes(20).toString("hex"), livreurPosition: Prisma.DbNull } : {}),
    },
  });
  if (commande.livreurId) {
    await envoyerEtapeCommande({ commandeId: commande.id, etape: "livreur_retire", extra: { acteur: "marchand", livreurId: commande.livreurId, remplace: true, secours: "relais" } });
  }
  const { prevenirAgence } = await import("@/lib/agences-livraison");
  if (commande.agenceId) await prevenirAgence(commande.agenceId, { titre: `Course #${commande.numero} reprise`, message: `${commande.tenant.nomBoutique} a confié cette commande à une autre agence.`, type: "course_retiree" }).catch(() => {});
  await prevenirAgence(agence.id, { titre: `Nouvelle course #${commande.numero}`, message: `${commande.tenant.nomBoutique} · ${commande.ville} : choisissez un livreur.`, type: "nouvelle_livraison" }).catch(() => {});
  return { ok: true, numero: commande.numero, agenceNom: agence.nom };
}

/**
 * Le marchand confirme avoir reçu l'argent liquide (paiement à la livraison) remis
 * par un livreur. Le livreur ne peut jamais se marquer remis lui-même.
 */
export async function marquerEspecesRemises(p: {
  tenantId: string;
  userId: string | null; // null : autorisé depuis la bulle Stella (tracé dans le journal des décisions)
  commandeIds?: string[];
  livreurId?: string; // toutes les commandes non remises de ce livreur
}): Promise<Resultat<{ count: number }>> {
  if (!p.commandeIds?.length && !p.livreurId) return { ok: false, status: 400, error: "Précise les commandes ou le livreur" };
  // Pas de quota ici : enregistrer l'argent liquide reçu du livreur n'est jamais bloqué.
  const { count } = await prisma.commande.updateMany({
    where: {
      tenantId: p.tenantId,
      ...(p.commandeIds?.length ? { id: { in: p.commandeIds } } : { livreurId: p.livreurId }),
      methodePaiement: { in: ["whatsapp_cod", "direct_cod"] },
      statut: "livree",
      codRemis: false,
    },
    data: { codRemis: true, codRemisAt: new Date(), codRemisParId: p.userId },
  });
  return { ok: true, count };
}
