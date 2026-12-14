// Achat d'un nom de domaine par un marchand : paiement Mobile Money (pawaPay), puis enregistrement
// chez le registraire, DNS vers AXSO et branchement comme domaine de la boutique. Seul le statut
// relu chez pawaPay déclenche l'enregistrement ; un refus du registraire après paiement passe en
// « echec » et prévient l'équipe pour un remboursement manuel (comme les retraits).
import { randomUUID, createHmac } from "crypto";
import { prisma } from "@/lib/prisma";
import { clientPawapay, type ClientPawapay, type EtatDepot } from "@/lib/paiements/pawapay";
import { convertir } from "@/lib/paiements/commande-numerique";
import { preparerDepot, lancerDepot } from "@/lib/paiements/depot-direct";
import { tauxDuJour } from "@/lib/taux-change";
import { ErreurRegistraire, enregistrerDomaine, pointerVersAxso, renouvelerDomaine, verifierDisponibilite } from "@/lib/registraire";
import { notifierMarchand } from "@/lib/notifications-marchand";
import { ajouterDomaineVercel, normaliserDomaine, oublierDomaine } from "@/lib/domaines";
import { envoyerEmail } from "@/lib/email";
import { crediterPlateforme } from "@/lib/wallet";

const ALERTE = process.env.ALERTE_EMAIL || "axedigital00@gmail.com";

/** Démarre l'achat : prix relu chez le registraire, paiement Mobile Money lancé sur le téléphone. */
export async function demarrerAchatDomaine(p: { tenantId: string; userId: string; domaine: string; telephone: string; origine: string }, client: ClientPawapay | null = clientPawapay()) {
  const domaine = normaliserDomaine(p.domaine);
  if (!domaine) throw new ErreurRegistraire("Domaine invalide", 400);
  if (!client) throw new ErreurRegistraire("Paiement en ligne bientôt disponible", 503);
  if (await prisma.domaineAchete.findFirst({ where: { domaine, statut: { in: ["enregistrement", "actif"] } } })) throw new ErreurRegistraire("Ce domaine est déjà pris", 409);
  const taux = await tauxDuJour();
  const [offre] = await verifierDisponibilite([domaine], taux);
  if (!offre?.disponible) throw new ErreurRegistraire("Ce domaine n'est plus disponible", 409);
  const depot = await preparerDepot(client, p.telephone);
  const montant = convertir(offre.prixXaf, "XAF", depot.devise, taux);
  const id = randomUUID();
  await prisma.$transaction([
    prisma.paiementPawapay.create({ data: { id, type: "domaine", tenantId: p.tenantId, userId: p.userId, montant, devise: depot.devise, pays: depot.pays } }),
    prisma.domaineAchete.create({ data: { tenantId: p.tenantId, domaine, prixUsd: offre.prixUsd, prixXaf: offre.prixXaf, paiementId: id } }),
  ]);
  try {
    await lancerDepot(client, { depositId: id, telephone: depot.telephone, operateur: depot.operateur, montant, devise: depot.devise, message: `AXSO domaine`, retour: `${p.origine}/dashboard/parametres/domaine?achat=${id}` });
  } catch (e) {
    await prisma.paiementPawapay.update({ where: { id }, data: { statut: "echoue", motifEchec: e instanceof Error ? e.message.slice(0, 200) : "Paiement refusé" } });
    await prisma.domaineAchete.updateMany({ where: { paiementId: id }, data: { statut: "abandonne" } });
    throw e;
  }
  return { id, montant, devise: depot.devise };
}

/** Marque le paiement payé et l'inscrit au portefeuille Axso, une seule fois. Renvoie 0 si c'était déjà fait. */
async function encaisserDomaine(p: { id: string; tenantId: string; type: string; montant: number; devise: string }, d: EtatDepot, maintenant: Date) {
  const taux = await tauxDuJour();
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.paiementPawapay.updateMany({ where: { id: p.id, statut: { in: ["cree", "echoue"] } }, data: { statut: "paye", payeLe: maintenant, referenceOperateur: d.reference, motifEchec: null } });
    if (count) await crediterPlateforme(tx, { type: "CREDIT", montant: p.montant, devise: p.devise, taux, reference: `DOM-${p.tenantId}-${p.id}`, description: p.type === "domaine" ? "Achat de domaine" : "Renouvellement de domaine" });
    return count;
  });
}

/** Appelé pour tout dépôt de type « domaine » (rappel pawaPay ou passe de rattrapage). Idempotent. */
export async function appliquerDepotDomaine(id: string, d: EtatDepot, maintenant = new Date()) {
  const p = await prisma.paiementPawapay.findUnique({ where: { id } });
  if (!p || p.type !== "domaine" || p.statut === "paye" || p.statut === "a_verifier") return;
  if (d.etat === "echoue" || (d.etat === "introuvable" && maintenant.getTime() - p.createdAt.getTime() >= 15 * 60_000)) {
    await prisma.paiementPawapay.updateMany({ where: { id, statut: "cree" }, data: { statut: "echoue", motifEchec: d.motif ?? "Paiement abandonné" } });
    await prisma.domaineAchete.updateMany({ where: { paiementId: id, statut: "paiement" }, data: { statut: "abandonne" } });
    return;
  }
  if (d.etat !== "paye") return;
  if (d.montant !== p.montant || d.devise !== p.devise) {
    await prisma.paiementPawapay.updateMany({ where: { id, statut: { in: ["cree", "echoue"] } }, data: { statut: "a_verifier", motifEchec: `Reçu ${d.montant} ${d.devise}`, referenceOperateur: d.reference } });
    return;
  }
  const count = await encaisserDomaine(p, d, maintenant);
  if (count) await enregistrerAchat(id);
}

/** Payé → enregistré chez le registraire → DNS → domaine de la boutique. */
async function enregistrerAchat(paiementId: string) {
  const achat = await prisma.domaineAchete.findUnique({ where: { paiementId } });
  if (!achat || achat.statut !== "paiement") return;
  await prisma.domaineAchete.update({ where: { id: achat.id }, data: { statut: "enregistrement" } });
  const t = await prisma.tenant.findUnique({ where: { id: achat.tenantId }, select: { slug: true, nomBoutique: true, email: true, telephone: true, adresse: true, pays: true, customDomain: true } });
  try {
    if (!t) throw new Error("Boutique introuvable");
    const [prenom, ...reste] = t.nomBoutique.split(" ");
    const { expireLe } = await enregistrerDomaine(achat.domaine, achat.prixUsd, {
      prenom: prenom || t.nomBoutique, nom: reste.join(" ") || t.nomBoutique, societe: t.nomBoutique,
      adresse: t.adresse || "—", ville: t.adresse || "—", pays: t.pays.length === 2 ? t.pays : "CM", telephone: t.telephone || "237000000000", email: t.email,
    });
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { statut: "actif", expireLe, erreur: null } });
  } catch (e) {
    const erreur = e instanceof Error ? e.message.slice(0, 300) : "Refus du registraire";
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { statut: "echec", erreur } });
    await envoyerEmail({ from: "Axso <noreply@axsoafrica.com>", to: ALERTE, subject: `Domaine payé mais non enregistré : ${achat.domaine}`, html: `<p>Le domaine <b>${achat.domaine}</b> a été payé (${achat.prixXaf} FCFA, paiement ${paiementId}) mais le registraire l'a refusé : ${erreur}.</p><p>À enregistrer à la main ou à rembourser.</p>` }).catch(() => {});
    return;
  }
  // Le domaine est à la boutique : DNS vers AXSO, puis branchement (même chemin que la saisie manuelle).
  try {
    const preuve = createHmac("sha256", process.env.AUTH_SECRET!).update(JSON.stringify(["domaine", achat.tenantId, achat.domaine])).digest("hex");
    if (process.env.CF_SAAS_TARGET) await pointerVersAxso(achat.domaine, process.env.CF_SAAS_TARGET, preuve);
    // www aussi (pointé par pointerVersAxso) : sans hostname déclaré, il finirait en erreur Cloudflare ; proxy.ts le renvoie vers le domaine nu.
    for (const nom of [achat.domaine, `www.${achat.domaine}`]) {
      const ajout = await ajouterDomaineVercel(nom);
      if (!ajout.ok) throw new Error(ajout.erreur);
    }
    await prisma.tenant.update({ where: { id: achat.tenantId }, data: { customDomain: achat.domaine, domaineActifAt: null } });
    if (t) oublierDomaine(t.slug, t.customDomain);
  } catch (e) {
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { erreur: `Branchement : ${e instanceof Error ? e.message.slice(0, 250) : "échec"}` } });
  }
}

// ── Renouvellement ──────────────────────────────────────────────────────────
// Le Mobile Money ne permet pas de prélever : le marchand paie chaque année depuis Paramètres › Domaine.
// Le dépôt est de type « domaine_renouvellement », plan = id de l'achat.

/** Lance le paiement du renouvellement d'un an (prix relu chez le registraire). */
export async function demarrerRenouvellement(p: { tenantId: string; userId: string; achatId: string; telephone: string; origine: string }, client: ClientPawapay | null = clientPawapay()) {
  const achat = await prisma.domaineAchete.findFirst({ where: { id: p.achatId, tenantId: p.tenantId, statut: "actif" } });
  if (!achat) throw new ErreurRegistraire("Domaine introuvable", 404);
  if (!client) throw new ErreurRegistraire("Paiement en ligne bientôt disponible", 503);
  const taux = await tauxDuJour();
  const [offre] = await verifierDisponibilite([achat.domaine], taux).catch(() => []);
  const prixUsd = offre?.renouvellementUsd || achat.prixUsd;
  const prixXaf = offre?.renouvellementXaf || achat.prixXaf;
  const depot = await preparerDepot(client, p.telephone);
  const montant = convertir(prixXaf, "XAF", depot.devise, taux);
  const id = randomUUID();
  await prisma.paiementPawapay.create({ data: { id, type: "domaine_renouvellement", tenantId: p.tenantId, userId: p.userId, plan: achat.id, jours: Math.round(prixUsd * 100), montant, devise: depot.devise, pays: depot.pays } });
  try {
    await lancerDepot(client, { depositId: id, telephone: depot.telephone, operateur: depot.operateur, montant, devise: depot.devise, message: `AXSO domaine`, retour: `${p.origine}/dashboard/parametres/domaine?achat=${id}` });
  } catch (e) {
    await prisma.paiementPawapay.update({ where: { id }, data: { statut: "echoue", motifEchec: e instanceof Error ? e.message.slice(0, 200) : "Paiement refusé" } });
    throw e;
  }
  return { id, montant, devise: depot.devise };
}

/** Dépôt de renouvellement confirmé → renouvellement chez le registraire (prix en cents USD gardé dans `jours`). */
export async function appliquerDepotRenouvellement(id: string, d: EtatDepot, maintenant = new Date()) {
  const p = await prisma.paiementPawapay.findUnique({ where: { id } });
  if (!p || p.type !== "domaine_renouvellement" || !p.plan || p.statut === "paye" || p.statut === "a_verifier") return;
  if (d.etat === "echoue" || (d.etat === "introuvable" && maintenant.getTime() - p.createdAt.getTime() >= 15 * 60_000)) {
    await prisma.paiementPawapay.updateMany({ where: { id, statut: "cree" }, data: { statut: "echoue", motifEchec: d.motif ?? "Paiement abandonné" } });
    return;
  }
  if (d.etat !== "paye") return;
  if (d.montant !== p.montant || d.devise !== p.devise) {
    await prisma.paiementPawapay.updateMany({ where: { id, statut: { in: ["cree", "echoue"] } }, data: { statut: "a_verifier", motifEchec: `Reçu ${d.montant} ${d.devise}`, referenceOperateur: d.reference } });
    return;
  }
  const count = await encaisserDomaine(p, d, maintenant);
  if (!count) return;
  const achat = await prisma.domaineAchete.findUnique({ where: { id: p.plan } });
  if (!achat) return;
  try {
    const { expireLe } = await renouvelerDomaine(achat.domaine, (p.jours ?? 0) / 100);
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { expireLe: expireLe ?? achat.expireLe, erreur: null } });
  } catch (e) {
    const erreur = e instanceof Error ? e.message.slice(0, 300) : "Refus du registraire";
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { erreur: `Renouvellement : ${erreur}` } });
    await envoyerEmail({ from: "Axso <noreply@axsoafrica.com>", to: ALERTE, subject: `Renouvellement payé mais refusé : ${achat.domaine}`, html: `<p>Le renouvellement de <b>${achat.domaine}</b> a été payé (paiement ${id}) mais le registraire l'a refusé : ${erreur}.</p><p>À renouveler à la main ou à rembourser.</p>` }).catch(() => {});
  }
}

/** Passe quotidienne : rappel au marchand 30, 7 et 1 jour(s) avant l'expiration. */
export async function passeRappelsDomaines(maintenant = new Date()) {
  const jour = 86_400_000;
  const achats = await prisma.domaineAchete.findMany({ where: { statut: "actif", expireLe: { gte: maintenant, lte: new Date(maintenant.getTime() + 31 * jour) } }, select: { tenantId: true, domaine: true, expireLe: true } });
  let envoyes = 0;
  for (const a of achats) {
    const reste = Math.ceil((a.expireLe!.getTime() - maintenant.getTime()) / jour);
    if (![30, 7, 1].includes(reste)) continue;
    await notifierMarchand({ tenantId: a.tenantId, type: "domaine", titre: `Votre domaine ${a.domaine} expire dans ${reste} jour${reste > 1 ? "s" : ""}`, message: "Renouvelez-le pour que votre boutique reste en ligne à cette adresse.", lien: "/dashboard/parametres/domaine" }).catch(() => null);
    envoyes++;
  }
  return { rappels: envoyes };
}
