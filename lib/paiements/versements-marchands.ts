// Retrait d'un marchand versé automatiquement par pawaPay (Mobile Money).
// Le retrait est déjà débité du solde disponible (lib/wallet.ts initierRetrait). Ici : opérateur
// reconnu d'après le numéro, frais du versement déduits du montant envoyé (payés par le marchand),
// payout pawaPay avec un identifiant stable (un nouvel envoi du même payoutId est ignoré par pawaPay :
// jamais de double versement). L'issue arrive par rappel ou par la tâche planifiée ; un échec
// recrédite le marchand (appliquerStatutTransfert → rembourserRetraitEchoue).
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { appliquerStatutTransfert, EMAIL_RETRAITS, refRetrait, signalerRetraitAValider } from "@/lib/wallet";
import { clientPawapay, deviseIso3, paysPawapay, type ClientPawapay } from "./pawapay";

/** Versement automatique possible dans ce pays (au moins un opérateur ouvert aux versements sur le compte) ? */
export async function versementAutoPossible(paysIso2: string | null | undefined, client: ClientPawapay | null = clientPawapay()) {
  if (!client || !paysIso2) return false;
  const iso3 = paysPawapay(paysIso2)?.iso3;
  if (!iso3) return false;
  const conf = await client.configuration("PAYOUT").catch(() => []);
  return conf.some((c) => c.pays === iso3 && c.operateurs.some((o) => o.ouvert));
}

/** Frais d'un versement, en % du montant retiré, déduits de la somme envoyée (AXSO_FRAIS_RETRAIT_POURCENT). */
export const tauxFraisRetrait = (env: Record<string, string | undefined> = process.env) => {
  const v = Number(env.AXSO_FRAIS_RETRAIT_POURCENT ?? "0");
  return Number.isFinite(v) && v >= 0 && v < 20 ? v / 100 : 0;
};
export function fraisRetrait(montant: number, taux = tauxFraisRetrait()) {
  const frais = Math.ceil(montant * taux);
  return { frais, envoye: montant - frais };
}

/**
 * Opérateur et pays déduits du numéro ; le versement part dans la monnaie de ce pays, qui doit être
 * celle du retrait (sinon versement manuel : aucune conversion). Versements ouverts pour cet opérateur
 * sur le compte ? Sinon (ou en cas de doute) : circuit manuel, jamais un refus qui ferait échouer le retrait.
 */
async function cibleVersement(client: ClientPawapay, destinataire: string, devise: string) {
  const op = await client.operateur(destinataire).catch(() => null);
  const devisePays = op ? deviseIso3(op.pays) : null;
  const ouverts = op ? await client.configuration("PAYOUT").catch(() => []) : [];
  const versementOuvert = !!op && ouverts.some((c) => c.pays === op.pays && c.operateurs.some((o) => o.code === op.operateur && o.ouvert));
  if (op && devisePays && devisePays === devise && versementOuvert) return { op };
  return { raison: !op ? "Opérateur non reconnu" : devisePays !== devise ? `Devise ${devise} ≠ ${devisePays ?? op.pays}` : "Versement automatique non ouvert pour cet opérateur" };
}

/**
 * Solde du compte pawaPay insuffisant (ou illisible) pour un versement : Axso est alerté (push + e-mail),
 * une seule fois par retrait (au passage en attente_solde). Rien à valider : le versement repart seul.
 */
export async function alerterSoldePawapay(p: { pour: "un marchand" | "un parrain"; montant: number; devise: string; solde: number | null; beneficiaire: string; destinataire: string; reference: string; lien: string }) {
  const { pousserAdmins } = await import("@/lib/push");
  const { envoyerEmailTexte } = await import("@/lib/email");
  const { SITE_AXSO } = await import("@/lib/utils");
  const montant = `${p.montant.toLocaleString("fr-FR")} ${p.devise}`;
  const solde = p.solde === null ? "illisible" : `${p.solde.toLocaleString("fr-FR")} ${p.devise}`;
  const sujet = `Solde pawaPay insuffisant pour payer ${p.pour} : ${montant} à verser, solde ${solde}`;
  await Promise.allSettled([
    pousserAdmins({ titre: "Solde pawaPay insuffisant", message: `${montant} à verser à ${p.beneficiaire}, solde ${solde}`, lien: p.lien, type: "retrait_a_valider" }),
    envoyerEmailTexte({
      a: EMAIL_RETRAITS, repondreA: EMAIL_RETRAITS, boutique: "Axso", sujet,
      texte: `${sujet}.\n\nBénéficiaire : ${p.beneficiaire}, ${p.destinataire}. Réf. ${p.reference}.\n\nRien à valider : le versement repart tout seul dès que le solde suffit (vérifié à chaque passage de la tâche planifiée, toutes les 5 minutes). Approvisionnez le portefeuille pawaPay de ce pays.\n\n${SITE_AXSO}${p.lien}`,
    }),
  ]);
}

/**
 * Lance (ou relance, sans risque de doublon) le versement pawaPay d'un retrait Mobile Money.
 * Statuts : en_attente (circuit manuel : seul état que l'admin peut clôturer à la main) → attente_solde
 * (solde pawaPay insuffisant, retenté par la tâche planifiée) → traitement (versement parti) → complete / echoue.
 */
export async function lancerVersement(retraitId: string, client: ClientPawapay | null = clientPawapay()): Promise<"envoye" | "manuel" | "refuse" | "attente_solde"> {
  const r = await prisma.retrait.findUnique({ where: { id: retraitId } });
  if (!r || !["en_attente", "traitement", "attente_solde"].includes(r.statut) || r.methode !== "mobile_money") return "manuel";
  // Sans pawaPay (ou pays non couvert), le circuit manuel reste : Axso est prévenu et verse à la main.
  // Un retrait déjà en attente de solde n'y bascule jamais (couverture momentanément illisible : on retentera).
  if (!client) {
    if (r.statut === "attente_solde") return "attente_solde";
    await signalerRetraitAValider(r.id).catch(() => {}); return "manuel";
  }
  const cible = await cibleVersement(client, r.destinataire, r.devise);
  if ("raison" in cible) {
    if (r.statut === "attente_solde") return "attente_solde";
    await prisma.retrait.update({ where: { id: r.id }, data: { notes: [r.notes, `${cible.raison} : versement manuel`].filter(Boolean).join(" · ") } });
    await signalerRetraitAValider(r.id).catch(() => {});
    return "manuel";
  }
  const { op } = cible;
  // Solde pawaPay vérifié avant d'envoyer : insuffisant ou illisible → le retrait attend (déjà débité du
  // portefeuille du marchand, ni échec ni recrédit) ; Axso alerté une fois, au passage en attente_solde.
  if (!r.payoutId) {
    const solde = await client.solde(op.pays, r.devise, op.operateur).catch(() => null);
    if (solde === null || solde < r.montant) {
      const { count } = await prisma.retrait.updateMany({ where: { id: r.id, statut: { in: ["en_attente", "traitement"] } }, data: { statut: "attente_solde" } });
      if (count) {
        const t = await prisma.tenant.findUnique({ where: { id: r.tenantId }, select: { nomBoutique: true } });
        await alerterSoldePawapay({ pour: "un marchand", montant: r.montant, devise: r.devise, solde, beneficiaire: t?.nomBoutique ?? r.tenantId, destinataire: r.destinataire, reference: refRetrait(r.id), lien: "/admin/finances" })
          .catch((e) => console.error("[wallet/retrait] alerte solde", r.id, e?.message));
      }
      return "attente_solde";
    }
  }
  const { frais, envoye } = fraisRetrait(r.montant);
  const payoutId = r.payoutId ?? randomUUID();
  await prisma.retrait.updateMany({ where: { id: r.id, payoutId: null }, data: { payoutId, frais, operateur: op.operateur, destinataire: `+${op.telephone}` } });
  const id = (await prisma.retrait.findUniqueOrThrow({ where: { id: r.id }, select: { payoutId: true } })).payoutId!;
  // Statut posé AVANT l'envoi : un versement parti n'est jamais « en_attente » (liste manuelle de l'admin) ;
  // la tâche planifiée relit tout « traitement » (réponse perdue comprise).
  await prisma.retrait.updateMany({ where: { id: r.id, statut: { in: ["en_attente", "attente_solde"] } }, data: { statut: "traitement" } });
  const res = await client.verser({ payoutId: id, telephone: op.telephone, operateur: op.operateur, montant: envoye, devise: r.devise, message: "AXSO retrait" }).catch(() => null);
  if (res && !res.accepte) {
    await prisma.retrait.update({ where: { id: r.id }, data: { notes: [r.notes, `Versement refusé : ${res.motif}`].filter(Boolean).join(" · ") } });
    await appliquerStatutTransfert(r.id, "failed");
    return "refuse";
  }
  return "envoye"; // accepté, ou réponse perdue : la tâche planifiée relit le statut (et relance le même payoutId si besoin)
}


/** Applique l'issue d'un versement relue chez pawaPay (rappel ou tâche planifiée). */
export async function synchroniserVersement(payoutId: string, client: ClientPawapay | null = clientPawapay()) {
  if (!client) return;
  const r = await prisma.retrait.findUnique({ where: { payoutId }, select: { id: true, statut: true, createdAt: true } });
  if (!r) return synchroniserVersementAffilie(payoutId, client);
  if (!["en_attente", "traitement"].includes(r.statut)) return;
  const e = await client.versement(payoutId);
  if (e.etat === "paye") await appliquerStatutTransfert(r.id, "complete", e.reference ?? undefined);
  else if (e.etat === "echoue") await appliquerStatutTransfert(r.id, "failed");
  else if (e.etat === "introuvable" && Date.now() - r.createdAt.getTime() > 2 * 60_000) await lancerVersement(r.id, client);
}

/** Filet de sécurité : versements dont le rappel n'est pas arrivé. */
export async function passeVersements(client: ClientPawapay | null = clientPawapay()) {
  if (!client) return { actif: false, verifies: 0 };
  const attente = await prisma.retrait.findMany({
    where: { payoutId: { not: null }, statut: { in: ["en_attente", "traitement"] }, createdAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
    select: { payoutId: true }, take: 100,
  });
  const affilies = await prisma.retraitAffilie.findMany({
    where: { payoutId: { not: null }, statut: "traitement", createdAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
    select: { payoutId: true }, take: 100,
  });
  for (const r of [...attente, ...affilies]) await synchroniserVersement(r.payoutId!, client).catch((e) => console.error("[pawapay] versement", r.payoutId, e instanceof Error ? e.message : e));
  // Retraits en attente de solde (marchands, puis affiliés) : retentés à chaque passage, sans limite de durée.
  const soldesM = await prisma.retrait.findMany({ where: { statut: "attente_solde" }, orderBy: { createdAt: "asc" }, select: { id: true }, take: 100 });
  for (const r of soldesM) await lancerVersement(r.id, client).catch((e) => console.error("[pawapay] attente de solde", r.id, e instanceof Error ? e.message : e));
  const soldes = await prisma.retraitAffilie.findMany({ where: { statut: "attente_solde" }, orderBy: { createdAt: "asc" }, select: { id: true }, take: 100 });
  for (const r of soldes) await lancerVersementAffilie(r.id, client).catch((e) => console.error("[pawapay] attente de solde", r.id, e instanceof Error ? e.message : e));
  return { actif: true, verifies: attente.length + affilies.length + soldesM.length + soldes.length };
}

// ─── Retraits des affiliés et parrains (commissions) : même circuit, sans validation d'Axso ───
// Les commissions sont déjà marquées versées (« payee ») et rattachées au retrait par
// demanderRetraitAffilie. Statut : traitement (versement parti) → complete, ou echoue (commissions
// de nouveau disponibles) ; attente_solde = solde pawaPay insuffisant, retenté à chaque passage de la
// tâche planifiée (Axso alerté une fois) ; en_attente = circuit manuel (pays ou opérateur non couvert).

/** Lance (ou relance, sans doublon : payoutId stable) le versement pawaPay d'un retrait d'affilié. */
export async function lancerVersementAffilie(retraitId: string, client: ClientPawapay | null = clientPawapay()): Promise<"envoye" | "manuel" | "refuse" | "attente_solde"> {
  const { signalerRetraitAffilie, cloturerRetraitAffilie } = await import("@/lib/affiliation");
  const r = await prisma.retraitAffilie.findUnique({ where: { id: retraitId } });
  if (!r || !["en_attente", "traitement", "attente_solde"].includes(r.statut)) return "manuel";
  const cible = client ? await cibleVersement(client, r.destinataire, r.devise) : { raison: "pawaPay non configuré" };
  if (!client || "raison" in cible) {
    if (r.statut === "attente_solde") return "attente_solde"; // couverture momentanément illisible : on retentera
    console.warn("[affiliation] versement manuel", r.id, "raison" in cible ? cible.raison : "");
    await signalerRetraitAffilie(r.id).catch((e) => console.error("[affiliation] alerte retrait", r.id, e?.message));
    return "manuel";
  }
  const { op } = cible;
  // Solde du compte pawaPay vérifié avant d'envoyer : insuffisant (ou illisible) → le retrait attend,
  // sans échec ni recrédit ; Axso est alerté une seule fois (au passage en attente_solde).
  if (!r.payoutId) {
    const solde = await client.solde(op.pays, r.devise, op.operateur).catch(() => null);
    if (solde === null || solde < r.montant) {
      const { count } = await prisma.retraitAffilie.updateMany({ where: { id: r.id, statut: { in: ["en_attente", "traitement"] } }, data: { statut: "attente_solde" } });
      if (count) {
        const u = await prisma.user.findUnique({ where: { id: r.userId }, select: { name: true, email: true } });
        await alerterSoldePawapay({ pour: "un parrain", montant: r.montant, devise: r.devise, solde, beneficiaire: `${u?.name ?? "affilié"}${u?.email ? ` (${u.email})` : ""}`, destinataire: r.destinataire, reference: `AXSO-AFF-${r.id}`, lien: "/admin/affilies" })
          .catch((e) => console.error("[affiliation] alerte solde", r.id, e?.message));
      }
      return "attente_solde";
    }
  }
  const { envoye } = fraisRetrait(r.montant);
  await prisma.retraitAffilie.updateMany({ where: { id: r.id, payoutId: null }, data: { payoutId: randomUUID(), operateur: op.operateur, destinataire: `+${op.telephone}` } });
  const id = (await prisma.retraitAffilie.findUniqueOrThrow({ where: { id: r.id }, select: { payoutId: true } })).payoutId!;
  // Statut posé AVANT l'envoi : la tâche planifiée relit tout retrait « traitement » (réponse perdue comprise).
  await prisma.retraitAffilie.updateMany({ where: { id: r.id, statut: { in: ["en_attente", "attente_solde"] } }, data: { statut: "traitement" } });
  const res = await client.verser({ payoutId: id, telephone: op.telephone, operateur: op.operateur, montant: envoye, devise: r.devise, message: "AXSO commissions" }).catch(() => null);
  if (res && !res.accepte) {
    console.warn("[affiliation] versement refusé", r.id, res.motif);
    await cloturerRetraitAffilie(r.id, false);
    return "refuse";
  }
  return "envoye";
}

async function synchroniserVersementAffilie(payoutId: string, client: ClientPawapay) {
  const r = await prisma.retraitAffilie.findUnique({ where: { payoutId }, select: { id: true, statut: true, updatedAt: true } });
  if (!r || r.statut !== "traitement") return;
  const { cloturerRetraitAffilie } = await import("@/lib/affiliation");
  const e = await client.versement(payoutId);
  if (e.etat === "paye") await cloturerRetraitAffilie(r.id, true);
  else if (e.etat === "echoue") await cloturerRetraitAffilie(r.id, false);
  else if (e.etat === "introuvable" && Date.now() - r.updatedAt.getTime() > 2 * 60_000) await lancerVersementAffilie(r.id, client);
}
