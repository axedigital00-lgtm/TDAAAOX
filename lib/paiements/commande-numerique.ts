// Commandes payées en ligne par pawaPay (Mobile Money) : produits numériques ET physiques, un seul flux.
// 1. creerCommandeNumerique (numérique) ou app/api/commandes/whatsapp-creer (physique, canal « en_ligne ») :
//    prix relus en base, commande « en attente », preparerPaiementCommande puis lancerPaiementCommande
//    (le client valide sur son téléphone ; seule la marque AXSO est visible : lib/paiements/depot-direct.ts).
// 2. appliquerDepotCommande : seul le statut relu chez pawaPay marque la commande payée.
//    - Numérique : marchand crédité de 87 % (retirable après SEQUESTRE_NUMERIQUE_HEURES), Axso garde 13 %
//      (frais pawaPay compris), et l'accès au produit part tout seul (livrerCommandeDigitale).
//    - Physique : marchand crédité de son prix (partVendeur), Axso garde la majoration en ligne ; la part du
//      marchand reste en séquestre (SEQUESTRE_LIVRAISON) jusqu'à la livraison confirmée (libererSequestreCommande).
//    Paiement échoué ou abandonné : commande annulée, stock et code promo rendus (libererCommande).
import { emettreFacture } from "@/lib/factures";
import { notifierEtapeCommande } from "@/lib/notifications-commande";
import { randomBytes, randomUUID } from "crypto";
import type { PaiementPawapay } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PAIEMENT } from "@/lib/commandes";
import { genererNumeroCommande } from "@/lib/utils";
import { noterReponses } from "@/lib/reglages-produit";
import { emailReel } from "@/lib/email";
import { reductionPromo, filtreUsagePromo, repartitionNumerique, partVendeur, TYPES_NUMERIQUES, COMMISSION_NUMERIQUE, MAJORATION_EN_LIGNE } from "@/lib/pricing";
import { libererCommande } from "@/lib/remboursement";
import { compterVentes } from "@/lib/stock";
import { publier } from "@/lib/controle-ia/evenements";
import { lireReglagesPaiement } from "@/lib/paiement-pays";
import { livrerCommandeDigitale, refusVenteNumerique, lienAccesCommande } from "@/lib/livraison-numerique";
import { notifierMarchand } from "@/lib/notifications-marchand";
import { versXAF } from "@/lib/devise-convert";
import { enregistrerConversionAffiliation } from "@/lib/affiliation";
import { tauxDuJour } from "@/lib/taux-change";
import { crediterPlateforme } from "@/lib/wallet";
import { clientPawapay, type ClientPawapay, type EtatDepot } from "./pawapay";
import { preparerDepot, lancerDepot, ErreurMobileMoney } from "./depot-direct";

/** Une vente numérique devient retirable par le marchand 24 h après le paiement. */
export const SEQUESTRE_NUMERIQUE_HEURES = 24;
/** Vente physique payée en ligne : en séquestre jusqu'à la livraison (date de libération remise à la livraison). */
export const SEQUESTRE_LIVRAISON = new Date("2100-01-01T00:00:00Z");
const ABANDON_MS = 15 * 60_000;

export class ErreurVente extends Error { constructor(message: string, public status = 400) { super(message); } }

/** Montant dans une autre devise (dépôt dans la monnaie du pays du client), arrondi à l'unité supérieure. */
export function convertir(montant: number, de: string, vers: string, taux: Record<string, number>): number {
  if (de === vers || (["XAF", "XOF"].includes(de) && ["XAF", "XOF"].includes(vers))) return Math.ceil(montant);
  const enXaf = de === "XAF" || de === "XOF" ? montant : versXAF(montant, de, taux);
  const t = vers === "XAF" || vers === "XOF" ? 1 : taux[vers];
  if (!t) throw new ErreurVente("Paiement indisponible dans cette monnaie", 422);
  return Math.ceil(enXaf * t);
}

export async function creerCommandeNumerique(p: {
  tenantId: string; produitId: string; quantite?: number; codePromo?: string | null; codeAffiliation?: string | null; reponses?: unknown;
  client: { nom: string; email: string; telephone: string; pays?: string }; origine: string;
}, client: ClientPawapay | null = clientPawapay()) {
  try { return await creer(p, client); }
  catch (e) { throw e instanceof ErreurMobileMoney ? new ErreurVente(e.message, e.status) : e; }
}

async function creer(p: Parameters<typeof creerCommandeNumerique>[0], client: ClientPawapay | null) {
  if (!client) throw new ErreurVente("Le paiement en ligne n'est pas encore disponible", 503);
  const nom = p.client.nom?.trim(), email = p.client.email?.trim().toLowerCase(), telephone = p.client.telephone?.trim();
  if (!nom || !telephone) throw new ErreurVente("Indiquez votre nom et votre numéro");
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErreurVente("Indiquez un e-mail valide : votre accès y sera envoyé");

  const tenant = await prisma.tenant.findUnique({ where: { id: p.tenantId }, select: { id: true, slug: true, statut: true, devise: true, nomBoutique: true } });
  if (!tenant || tenant.statut !== "active") throw new ErreurVente("Boutique introuvable", 404);
  const produit = await prisma.produit.findFirst({ where: { id: p.produitId, tenantId: tenant.id, actif: true }, select: { id: true, nom: true, type: true, prix: true, images: true, champsCommande: true } });
  if (!produit || !TYPES_NUMERIQUES.has(produit.type)) throw new ErreurVente("Produit introuvable", 404);
  const refus = await refusVenteNumerique([produit.id]);
  if (refus) throw new ErreurVente(refus, 409);
  const reponses = noterReponses(produit.champsCommande, p.reponses);
  if (reponses.erreur) throw new ErreurVente(reponses.erreur);

  // Prix et remise relus en base : jamais ceux du navigateur.
  const quantite = 1;
  const sousTotal = produit.prix * quantite;
  const promo = p.codePromo ? await prisma.codePromo.findFirst({ where: { tenantId: tenant.id, code: String(p.codePromo).toUpperCase(), actif: true } }) : null;
  const reduction = reductionPromo(promo, sousTotal, [{ produitId: produit.id, prix: produit.prix, quantite }]);
  const total = sousTotal - reduction;
  if (total <= 0) throw new ErreurVente("Montant invalide");
  const { depot, montantDepot } = await preparerPaiementCommande(client, telephone, total, tenant.devise);

  const clientRecord = await prisma.client.findFirst({ where: { tenantId: tenant.id, telephone } })
    ?? await prisma.client.create({ data: { tenantId: tenant.id, nom, email, telephone, pays: p.client.pays || null } });
  const depositId = randomUUID();
  const commande = await prisma.$transaction(async (tx) => {
    const c = await tx.commande.create({
      data: {
        tenantId: tenant.id, numero: genererNumeroCommande(), clientId: clientRecord.id,
        clientNom: nom, clientEmail: email || (emailReel(clientRecord.email) ? clientRecord.email : null), clientTelephone: telephone,
        adresseLivraison: "Produit numérique", ville: "—", pays: p.client.pays || depot.pays,
        tauxCommission: 0, // aucune majoration : les 13 % sont prélevés sur la part du marchand (repartitionNumerique)
        montantSousTotal: sousTotal, montantReduction: reduction, codePromoId: promo && reduction > 0 ? promo.id : null,
        montantLivraison: 0, montantTotal: total, devise: tenant.devise,
        statut: "en_attente", paiementStatut: PAIEMENT.ATTENTE, methodePaiement: "pawapay",
        codeAffiliation: p.codeAffiliation || null, noteClient: reponses.note,
        trackingToken: randomBytes(20).toString("hex"), livreurToken: randomBytes(20).toString("hex"),
        lignes: { create: [{ produitId: produit.id, nom: produit.nom, prix: produit.prix, quantite, imageUrl: produit.images[0] ?? null, variante: null }] },
      },
    });
    if (promo && reduction > 0) {
      const { count } = await tx.codePromo.updateMany({ where: filtreUsagePromo(promo), data: { utilisations: { increment: 1 } } });
      if (!count) throw new ErreurVente("Ce code promo vient d'être épuisé — réessayez sans le code", 409);
    }
    await tx.paiementPawapay.create({ data: { id: depositId, type: "commande", tenantId: tenant.id, commandeId: c.id, montant: montantDepot, devise: depot.devise, pays: depot.pays } });
    return c;
  });

  return lancerPaiementCommande(client, { depositId, depot, montantDepot, commande, tenant, origine: p.origine });
}

/** Opérateur, pays et monnaie déduits du numéro ; montant converti si le client paie dans une autre monnaie. */
export async function preparerPaiementCommande(client: ClientPawapay, telephone: string, total: number, deviseBoutique: string) {
  const depot = await preparerDepot(client, telephone);
  const montantDepot = convertir(total, deviseBoutique, depot.devise, await tauxDuJour());
  if ((depot.min && montantDepot < depot.min) || (depot.max && montantDepot > depot.max)) throw new ErreurVente("Ce montant n'est pas accepté par votre opérateur Mobile Money.", 422);
  return { depot, montantDepot };
}

/**
 * Lance le dépôt d'une commande déjà créée avec son PaiementPawapay (même transaction que la commande).
 * Refus immédiat : paiement échoué, commande annulée, stock rendu, puis ErreurVente.
 */
export async function lancerPaiementCommande(client: ClientPawapay, p: {
  depositId: string; depot: Awaited<ReturnType<typeof preparerDepot>>; montantDepot: number;
  commande: { id: string; numero: string }; tenant: { slug: string; nomBoutique: string }; origine: string;
}) {
  try {
    const { application } = await lancerDepot(client, {
      depositId: p.depositId, telephone: p.depot.telephone, operateur: p.depot.operateur, montant: p.montantDepot, devise: p.depot.devise,
      message: `AXSO ${p.tenant.nomBoutique}`, retour: `${p.origine}/${p.tenant.slug}/paiement?id=${p.depositId}`, reference: p.commande.numero,
    });
    return { id: p.depositId, numero: p.commande.numero, operateur: p.depot.nomOperateur, application };
  } catch (e) {
    await prisma.paiementPawapay.update({ where: { id: p.depositId }, data: { statut: "echoue", motifEchec: e instanceof Error ? e.message.slice(0, 200) : "Paiement refusé" } });
    await annulerCommandeNonPayee(p.commande.id);
    if (e instanceof ErreurMobileMoney) throw new ErreurVente(e.message, e.status);
    console.error("[mobile-money] commande", p.depositId, e instanceof Error ? e.message : e);
    throw new ErreurVente("Paiement indisponible pour le moment, réessayez dans quelques instants", 502);
  }
}

/** Paiement échoué ou abandonné : commande annulée, stock, code promo et commissions rendus, client prévenu. Idempotent. */
async function annulerCommandeNonPayee(commandeId: string) {
  const annulee = await prisma.$transaction(async (tx) => {
    const { count } = await tx.commande.updateMany({ where: { id: commandeId, paiementStatut: PAIEMENT.ATTENTE }, data: { paiementStatut: PAIEMENT.ECHOUE, statut: "annulee" } });
    if (count) await libererCommande(tx, { commandeId, motif: "Paiement en ligne non abouti", restock: true });
    return count > 0;
  });
  if (annulee) await notifierEtapeCommande({ commandeId, etape: "paiement_echoue", extra: { acteur: "systeme" } });
}

/** Idempotent : un rappel rejoué ou deux vérifications simultanées ne créditent le marchand qu'une fois. */
export async function appliquerDepotCommande(p: PaiementPawapay, d: EtatDepot, maintenant = new Date()) {
  if (!p.commandeId || p.statut === "paye" || p.statut === "a_verifier") return;
  if (d.etat === "echoue" || (d.etat === "introuvable" && maintenant.getTime() - p.createdAt.getTime() >= ABANDON_MS)) {
    const { count } = await prisma.paiementPawapay.updateMany({ where: { id: p.id, statut: "cree" }, data: { statut: "echoue", motifEchec: d.motif ?? "Paiement abandonné" } });
    if (count) await annulerCommandeNonPayee(p.commandeId);
    return;
  }
  if (d.etat !== "paye") return;
  if (Number(d.montant) !== p.montant || d.devise !== p.devise) {
    await prisma.paiementPawapay.updateMany({ where: { id: p.id, statut: { in: ["cree", "echoue"] } }, data: { statut: "a_verifier", motifEchec: `Reçu ${d.montant} ${d.devise}`, referenceOperateur: d.reference } });
    console.error("[pawapay] montant différent", p.id);
    return;
  }

  const commande = await prisma.commande.findUniqueOrThrow({
    where: { id: p.commandeId },
    select: { id: true, numero: true, tenantId: true, statut: true, montantTotal: true, montantLivraison: true, tauxCommission: true, devise: true, clientNom: true, clientEmail: true, clientTelephone: true, codeAffiliation: true, methodePaiement: true, lignes: { select: { produitId: true, prix: true, quantite: true, produit: { select: { type: true } } } } },
  });
  const physique = commande.lignes.some((l) => !TYPES_NUMERIQUES.has(l.produit?.type ?? ""));
  // Payée après son annulation (paiement abandonné puis validé tard) : le stock est déjà rendu, rien n'est crédité.
  if (physique && commande.statut === "annulee") {
    await prisma.paiementPawapay.updateMany({ where: { id: p.id, statut: { in: ["cree", "echoue"] } }, data: { statut: "a_verifier", motifEchec: "Payé après l'annulation de la commande : à rembourser", referenceOperateur: d.reference } });
    console.error("[pawapay] payé après annulation", p.id);
    return;
  }
  const { vendeur: part, axso } = physique
    ? (({ montantNet, montantCommission }) => ({ vendeur: montantNet, axso: montantCommission }))(partVendeur(commande.montantTotal, commande.montantLivraison, commande.tauxCommission ?? MAJORATION_EN_LIGNE, commande.devise, commande.lignes))
    : repartitionNumerique(commande.montantTotal, commande.devise);
  const taux = await tauxDuJour(); // hors transaction : aucun appel réseau pendant qu'elle est ouverte
  // Vente apportée par un affilié : sa commission sort de la part du marchand, Axso la lui verse (lib/affiliation.ts).
  const affilie = Math.min(await enregistrerConversionAffiliation({ commande, lignes: commande.lignes, tauxCommission: commande.tauxCommission ?? (physique ? MAJORATION_EN_LIGNE : 0) }), part);
  const vendeur = Math.round((part - affilie) * 100) / 100;
  const credite = await prisma.$transaction(async (tx) => {
    const { count } = await tx.paiementPawapay.updateMany({ where: { id: p.id, statut: { in: ["cree", "echoue"] } }, data: { statut: "paye", payeLe: maintenant, referenceOperateur: d.reference, motifEchec: null } });
    if (!count) return false;
    // Physique : payée, mais c'est le marchand qui la confirme et la prépare.
    await tx.commande.update({ where: { id: commande.id }, data: physique ? { paiementStatut: PAIEMENT.PAYE } : { paiementStatut: PAIEMENT.PAYE, statut: "confirmee" } });
    await compterVentes(tx, commande.id, 1); // numérique compris : un remboursement le décompte toujours
    // Part du marchand : comptée dans son solde tout de suite, retirable après le séquestre.
    const w = await tx.wallet.upsert({
      where: { tenantId: commande.tenantId },
      create: { tenantId: commande.tenantId, devise: commande.devise, solde: vendeur, totalRecu: vendeur, totalCommission: axso },
      update: { solde: { increment: vendeur }, totalRecu: { increment: vendeur }, totalCommission: { increment: axso } },
    });
    await tx.walletTransaction.create({ data: {
      walletId: w.id, type: "CREDIT", montant: vendeur, devise: w.devise, commandeId: commande.id, reference: `pawapay:${p.id}`,
      description: `Vente #${commande.numero} (${commande.montantTotal.toLocaleString("fr-FR")} ${commande.devise}, commission ${axso.toLocaleString("fr-FR")}${affilie ? `, affilié ${affilie.toLocaleString("fr-FR")}` : ""})`,
      disponibleLe: physique ? SEQUESTRE_LIVRAISON : new Date(maintenant.getTime() + SEQUESTRE_NUMERIQUE_HEURES * 3600_000),
    } });
    // Commission Axso : ligne lue par l'admin, le Command Center et la fiche commande…
    await tx.commission.create({ data: {
      commandeId: commande.id, tenantId: commande.tenantId, montantCommande: commande.montantTotal, montantCommission: axso, montantMarchand: vendeur,
      taux: physique ? commande.tauxCommission ?? MAJORATION_EN_LIGNE : COMMISSION_NUMERIQUE, devise: commande.devise, statut: "captured", capturedAt: maintenant,
    } });
    // …et argent réel, en XAF, dans le portefeuille plateforme.
    await crediterPlateforme(tx, { type: "COMMISSION", montant: axso, devise: commande.devise, taux, commandeId: commande.id, reference: `pawapay:${p.id}`, description: `Commission vente #${commande.numero}` });
    return true;
  });
  if (!credite) return;
  await emettreFacture(commande.id).catch((e) => console.error("[facture]", commande.numero, e?.message));
  publier(commande.tenantId, "order.paid", { commandeId: commande.id, numero: commande.numero, montant: commande.montantTotal, devise: commande.devise, methode: commande.methodePaiement });
  // Physique : marchand (tableau de bord + push) et client prévenus par la matrice de notifications.
  // Numérique : accès envoyé + notifierMarchand ci-dessous (pas de second avis au marchand).
  if (physique) return notifierEtapeCommande({ commandeId: commande.id, etape: "paiement_confirme", extra: { acteur: "systeme" } });
  await livrerCommandeDigitale(commande.id).catch((e) => console.error("[pawapay] livraison", commande.id, e instanceof Error ? e.message : e));
  await notifierMarchand({
    tenantId: commande.tenantId, type: "vente_payee", lien: "/dashboard/wallet",
    titre: `Nouvelle vente : ${vendeur.toLocaleString("fr-FR")} ${commande.devise} pour vous`,
    message: `${commande.clientNom} a payé la commande #${commande.numero}. L'accès lui a été envoyé ; votre part sera retirable dans ${SEQUESTRE_NUMERIQUE_HEURES} h.`,
  });
}

/** État d'un paiement de commande pour la page de retour du client (identifiant UUID non devinable). */
export async function etatPaiementCommande(id: string, client: ClientPawapay | null = clientPawapay()) {
  let p = await prisma.paiementPawapay.findUnique({ where: { id } });
  if (!p || p.type !== "commande" || !p.commandeId) return null;
  let lienAutorisation: string | undefined;
  if (p.statut === "cree" && client) {
    const d = await client.depot(id).catch(() => null);
    if (d) {
      lienAutorisation = d.lienAutorisation;
      await appliquerDepotCommande(p, d).catch((e) => console.error("[mobile-money] retour", id, e instanceof Error ? e.message : e));
    }
    p = await prisma.paiementPawapay.findUniqueOrThrow({ where: { id } });
  }
  const c = await prisma.commande.findUnique({
    where: { id: p.commandeId! },
    select: { numero: true, clientEmail: true, trackingToken: true, lignes: { select: { produitId: true, quantite: true, variante: true, produit: { select: { type: true } } } }, tenant: { select: { slug: true, nomBoutique: true, parametresPaiement: true } } },
  });
  const ligne = c?.lignes[0];
  const physique = !!c?.lignes.some((l) => !TYPES_NUMERIQUES.has(l.produit?.type ?? ""));
  const lienAcces = p.statut === "paye" && c && !physique ? await lienAccesCommande(c.tenant.slug, p.commandeId!) : null;
  // Physique : suivi de la commande une fois payée ; après un échec, retour au checkout du même article (réessayer ou payer à la livraison).
  const suivi = physique && p.statut === "paye" && c?.trackingToken ? `/${c.tenant.slug}/tracking/${c.trackingToken}` : null;
  const relance = physique && p.statut === "echoue" && ligne?.produitId
    ? `/${c!.tenant.slug}/checkout?${new URLSearchParams({ produit: ligne.produitId, quantite: String(ligne.quantite), ...(ligne.variante ? { variante: ligne.variante } : {}) })}`
    : null;
  return {
    statut: p.statut, numero: c?.numero, email: c?.clientEmail, boutique: c?.tenant.nomBoutique, slug: c?.tenant.slug, physique, lienAcces, suivi, relance,
    aLaLivraison: physique && lireReglagesPaiement(c?.tenant.parametresPaiement).livraison,
    lienAutorisation: p.statut === "cree" ? lienAutorisation ?? null : null,
  };
}

/** Livraison confirmée : la part du marchand sort du séquestre et devient retirable. Idempotent. */
export async function libererSequestreCommande(commandeId: string, maintenant = new Date()) {
  await prisma.walletTransaction.updateMany({ where: { commandeId, type: "CREDIT", disponibleLe: SEQUESTRE_LIVRAISON }, data: { disponibleLe: maintenant } });
}

/** Filet de sécurité (tâche planifiée) : libère les ventes en séquestre dont la commande est livrée. */
export async function libererSequestresLivres(maintenant = new Date()) {
  const bloques = await prisma.walletTransaction.findMany({ where: { type: "CREDIT", disponibleLe: SEQUESTRE_LIVRAISON, commandeId: { not: null } }, select: { commandeId: true }, take: 500 });
  const livrees = await prisma.commande.findMany({ where: { id: { in: bloques.map((b) => b.commandeId!) }, statut: "livree" }, select: { id: true } });
  for (const c of livrees) await libererSequestreCommande(c.id, maintenant);
  return livrees.length;
}
