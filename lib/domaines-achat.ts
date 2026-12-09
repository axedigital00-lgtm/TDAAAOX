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
import { ErreurRegistraire, enregistrerDomaine, pointerVersAxso, verifierDisponibilite } from "@/lib/registraire";
import { ajouterDomaineVercel, normaliserDomaine, oublierDomaine } from "@/lib/domaines";
import { envoyerEmail } from "@/lib/email";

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
  const { count } = await prisma.paiementPawapay.updateMany({ where: { id, statut: { in: ["cree", "echoue"] } }, data: { statut: "paye", payeLe: maintenant, referenceOperateur: d.reference, motifEchec: null } });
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
    const ajout = await ajouterDomaineVercel(achat.domaine);
    if (!ajout.ok) throw new Error(ajout.erreur);
    await prisma.tenant.update({ where: { id: achat.tenantId }, data: { customDomain: achat.domaine, domaineActifAt: null } });
    if (t) oublierDomaine(t.slug, t.customDomain);
  } catch (e) {
    await prisma.domaineAchete.update({ where: { id: achat.id }, data: { erreur: `Branchement : ${e instanceof Error ? e.message.slice(0, 250) : "échec"}` } });
  }
}
