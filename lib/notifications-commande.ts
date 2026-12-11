// NOTIFICATIONS DE COMMANDE : matrice unique étape × destinataire × canal. Tout ce qui prévient le
// client, le marchand ou le livreur d'une étape de commande passe ici (cycle de livraison, création,
// paiements, suivi temps réel, agences) — jamais d'envoi éparpillé ailleurs.
//
// - Client (souvent sans compte) : WhatsApp (Cloud API), e-mail s'il en a donné un, SMS (Africa's
//   Talking, seulement si WhatsApp n'est pas parti et que les clés existent), Web Push de la page de
//   suivi. Chaque message porte le lien de suivi.
// - Marchand : cloche du tableau de bord + push (notifierMarchand), seulement quand l'étape ne vient
//   pas de lui (client, livreur, paiement, système, agence).
// - Livreur : notification dans l'appli + push + WhatsApp.
//
// Idempotent : une étape = un envoi par destinataire (journal NotificationEnvoyee), sauf
// « code_renvoye » ; « en_livraison » et « tentative_echouee » repartent à chaque tentative, et
// « livreur_assigne »/« livreur_retire » à chaque livreur. Ne lève jamais : un envoi raté ne bloque
// jamais le changement de statut.
import { emettreFacture } from "@/lib/factures";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pousserLivreur, pousserSuivi } from "@/lib/push";
import { notifierMarchand } from "@/lib/notifications-marchand";
import { buildWhatsAppLink, envoyerWhatsApp } from "@/lib/whatsapp";
import { emailReel, envoyerConfirmationCommande, envoyerEmailTexte } from "@/lib/email";
import { envoyerSMS } from "@/lib/mcp/connectors/sms";
import { lienBoutique } from "@/lib/origine-site";
import { quotaCommandesAtteint } from "@/lib/abonnement";
import { formatMontant } from "@/lib/utils";

export type EtapeCommande = "recue" | "paiement_confirme" | "paiement_echoue" | "confirmee" | "en_preparation" | "livreur_assigne" | "livreur_retire" | "en_livraison" | "livreur_proche" | "livreur_arrive" | "livree" | "tentative_echouee" | "annulee" | "remboursee" | "code_renvoye";
export type Destinataire = "client" | "marchand" | "livreur";
export type Canal = "whatsapp" | "email" | "sms" | "push" | "tableau_de_bord" | "appli";

// ─── La matrice ──────────────────────────────────────────────────────────────
const TOUT: Canal[] = ["whatsapp", "email", "sms", "push"];
const MARCHAND: Canal[] = ["tableau_de_bord"]; // notifierMarchand = cloche + push des appareils du marchand
const LIVREUR: Canal[] = ["appli", "whatsapp"]; // Notification + pousserLivreur, et WhatsApp

export const MATRICE: Record<EtapeCommande, Partial<Record<Destinataire, Canal[]>>> = {
  recue:             { client: TOUT, marchand: MARCHAND },
  paiement_confirme: { client: TOUT, marchand: MARCHAND },
  paiement_echoue:   { client: TOUT, marchand: MARCHAND },
  confirmee:         { client: ["whatsapp", "email", "push"], marchand: MARCHAND },
  en_preparation:    { client: ["whatsapp", "push"] },
  livreur_assigne:   { client: ["whatsapp", "email", "push"], livreur: LIVREUR, marchand: MARCHAND },
  livreur_retire:    { client: ["whatsapp", "push"], livreur: LIVREUR, marchand: MARCHAND },
  en_livraison:      { client: TOUT, marchand: MARCHAND },
  livreur_proche:    { client: ["push", "whatsapp"] },
  livreur_arrive:    { client: ["push", "whatsapp", "sms"], marchand: MARCHAND },
  livree:            { client: ["whatsapp", "email", "push"], marchand: MARCHAND },
  tentative_echouee: { client: TOUT, marchand: MARCHAND },
  annulee:           { client: TOUT, livreur: LIVREUR, marchand: MARCHAND },
  remboursee:        { client: TOUT, marchand: MARCHAND },
  code_renvoye:      { client: ["whatsapp", "sms", "email", "push"] },
};

// WhatsApp client (ou livreur) non parti : le lien wa.me de secours est relayé au marchand
// (« WhatsApp à envoyer ») si rien d'autre n'a atteint le destinataire. Pas pour les étapes
// fréquentes et sans action (livreur proche/arrivé), ni pour celles venues du marchand par
// l'interface (il reçoit le lien directement : option secours "retour").
const RELAIS = new Set<EtapeCommande>(["recue", "confirmee", "en_preparation", "livreur_assigne", "livreur_retire", "en_livraison", "livree", "tentative_echouee", "annulee", "remboursee", "code_renvoye"]);
const REPETEES = new Set<EtapeCommande>(["en_livraison", "tentative_echouee"]);

export interface Contexte {
  commandeId: string;
  /** Qui a déclenché l'étape : le marchand n'est pas prévenu de ce qu'il a fait lui-même. */
  acteur?: "marchand" | "client" | "livreur" | "agence" | "systeme";
  livreurId?: string | null; // livreur concerné (retiré : l'ancien)
  remplace?: boolean; // livreur_retire suivi d'une nouvelle assignation : le client n'a que le message du nouveau
  tentative?: number; // echecCount de la commande
  livreurToken?: string | null;
}

/** Qui reçoit quoi pour cette étape (fonction pure, testée). cle = null : jamais dédoublonné. */
export function planifier(etape: EtapeCommande, ctx: Contexte): { destinataire: Destinataire; canaux: Canal[]; cle: string | null }[] {
  const lignes = MATRICE[etape];
  return (Object.keys(lignes) as Destinataire[])
    .filter((d) => !(d === "marchand" && ctx.acteur === "marchand"))
    .filter((d) => !(d === "livreur" && !ctx.livreurId))
    .filter((d) => !(d === "client" && etape === "livreur_retire" && ctx.remplace))
    .map((d) => ({ destinataire: d, canaux: lignes[d]!, cle: cleEnvoi(etape, d, ctx) }));
}

export function cleEnvoi(etape: EtapeCommande, destinataire: Destinataire, ctx: Contexte): string | null {
  if (etape === "code_renvoye") return null;
  const base = `${ctx.commandeId}:${etape}:${destinataire}`;
  if (REPETEES.has(etape)) return `${base}:${ctx.tentative ?? 0}`;
  // Un nouveau livreur (ou le même, réassigné : nouveau lien de course) = un nouvel envoi.
  if (etape === "livreur_assigne" || etape === "livreur_retire") return `${base}:${ctx.livreurId ?? "-"}:${(ctx.livreurToken ?? "").slice(0, 8)}`;
  return base;
}

// ─── Les textes ──────────────────────────────────────────────────────────────
interface Infos { facture?: { numero: string; lien: string } | null; numero: string; boutique: string; lien: string; client: string; ville: string; adresse: string; montant: string; articles: number; livreur: string | null; code: string | null; raison: string | null; especes: boolean; complement: string | null; whatsappCommande: boolean }

const suivi = (i: Infos) => i.lien ? `\nSuivre ma commande : ${i.lien}` : "";
const facture = (i: Infos) => i.facture ? `\nVotre facture n° ${i.facture.numero} : ${i.facture.lien}` : "";

export const TEXTES_CLIENT: Record<EtapeCommande, (i: Infos) => { titre: string; message: string }> = {
  recue: (i) => ({ titre: `Commande reçue — ${i.boutique}`, message: `Merci ${i.client} ! ${i.boutique} a bien reçu votre commande #${i.numero} (${i.montant}). Vous serez prévenu à chaque étape.${suivi(i)}` }),
  paiement_confirme: (i) => ({ titre: `Paiement reçu — ${i.boutique}`, message: `Votre paiement de ${i.montant} pour la commande #${i.numero} est confirmé. ${i.boutique} s'occupe de la suite.${facture(i)}${suivi(i)}` }),
  paiement_echoue: (i) => ({ titre: `Paiement non abouti — ${i.boutique}`, message: `Le paiement de la commande #${i.numero} n'a pas abouti. Vous pouvez réessayer depuis la boutique ${i.boutique}.${suivi(i)}` }),
  confirmee: (i) => ({ titre: `Commande confirmée — ${i.boutique}`, message: `${i.boutique} a confirmé votre commande #${i.numero}. Elle va être préparée.${suivi(i)}` }),
  en_preparation: (i) => ({ titre: `En préparation — ${i.boutique}`, message: `Votre commande #${i.numero} est en préparation chez ${i.boutique}.${suivi(i)}` }),
  livreur_assigne: (i) => ({ titre: `Votre livreur — ${i.boutique}`, message: `${i.livreur ?? "Un livreur"} livrera votre commande #${i.numero} de ${i.boutique}. Vous pourrez le suivre en direct dès son départ.${suivi(i)}` }),
  livreur_retire: (i) => ({ titre: `Livraison réorganisée — ${i.boutique}`, message: `${i.boutique} réorganise la livraison de votre commande #${i.numero}. Vous serez prévenu dès le départ.${suivi(i)}` }),
  en_livraison: (i) => ({ titre: `Commande en route — ${i.boutique}`, message: `Votre commande #${i.numero} est en route, livrée par ${i.livreur ?? "la boutique"}.${i.code ? `\nCode de remise : ${i.code} — donnez-le seulement quand vous avez votre colis.` : ""}${suivi(i)}` }),
  livreur_proche: (i) => ({ titre: `Votre livreur arrive — ${i.boutique}`, message: `${i.livreur ?? "Le livreur"} est à quelques minutes avec votre commande #${i.numero}.${i.code ? ` Gardez votre code ${i.code} sous la main.` : ""}${suivi(i)}` }),
  livreur_arrive: (i) => ({ titre: `Votre livreur est là — ${i.boutique}`, message: `${i.livreur ?? "Le livreur"} est arrivé avec votre commande #${i.numero}.${i.code ? ` Donnez votre code ${i.code} une fois le colis en main.` : ""}${suivi(i)}` }),
  livree: (i) => ({ titre: `Commande livrée — ${i.boutique}`, message: `Votre commande #${i.numero} est livrée. Merci pour votre confiance, ${i.boutique}.${facture(i)}${suivi(i)}` }),
  tentative_echouee: (i) => ({ titre: `Livraison manquée — ${i.boutique}`, message: `Le livreur n'a pas pu vous remettre la commande #${i.numero}${i.raison ? ` (${i.raison})` : ""}. ${i.boutique} organise une nouvelle tentative ; vous pouvez aussi contacter la boutique.${suivi(i)}` }),
  annulee: (i) => ({ titre: `Commande annulée — ${i.boutique}`, message: `Votre commande #${i.numero} chez ${i.boutique} a été annulée. Pour toute question, contactez la boutique.${suivi(i)}` }),
  remboursee: (i) => ({ titre: `Remboursement — ${i.boutique}`, message: `${i.boutique} vous rembourse la commande #${i.numero} (${i.montant}). ${i.especes ? "La boutique vous rend la somme directement." : "L'argent est renvoyé sur votre compte de paiement."}${suivi(i)}` }),
  code_renvoye: (i) => ({ titre: `Votre code de remise — ${i.boutique}`, message: `Code de remise de votre commande #${i.numero} : ${i.code ?? "—"}. Donnez-le au livreur seulement quand vous avez votre colis.${suivi(i)}` }),
};

const TEXTES_MARCHAND: Partial<Record<EtapeCommande, (i: Infos) => { type: string; titre: string; message: string }>> = {
  recue: (i) => ({ type: i.whatsappCommande ? "commande_whatsapp" : "nouvelle_commande", titre: `Nouvelle commande #${i.numero}`, message: `${i.client} · ${i.articles} article(s) · ${i.montant}${i.complement ? ` · ${i.complement}` : ""}` }),
  // Commande en ligne : le marchand n'en entend parler qu'au paiement, c'est sa « nouvelle commande ».
  paiement_confirme: (i) => ({ type: "nouvelle_commande", titre: `Nouvelle commande payée #${i.numero}`, message: `${i.client} a payé ${i.montant} · ${i.articles} article(s) · ${i.ville}` }),
  paiement_echoue: (i) => ({ type: "paiement_echoue", titre: `Paiement échoué #${i.numero}`, message: `Le paiement de ${i.client} (${i.montant}) n'a pas abouti.` }),
  confirmee: (i) => ({ type: "commande_confirmee", titre: `Commande #${i.numero} confirmée`, message: `${i.client} a confirmé sa commande.` }),
  livreur_assigne: (i) => ({ type: "livreur_assigne", titre: `Livreur assigné #${i.numero}`, message: `${i.livreur ?? "Un livreur"} livrera ${i.client}, ${i.ville}.` }),
  livreur_retire: (i) => ({ type: "livreur_retire", titre: `Livreur retiré #${i.numero}`, message: `La course de ${i.client} n'a plus de livreur.` }),
  en_livraison: (i) => ({ type: "livraison_demarree", titre: `Livraison #${i.numero} démarrée`, message: `${i.livreur ?? "Le livreur"} · ${i.client}, ${i.ville}` }),
  livreur_arrive: (i) => ({ type: "livreur_arrive", titre: `Livreur arrivé #${i.numero}`, message: `${i.livreur ?? "Le livreur"} est chez ${i.client}, ${i.ville}.` }),
  livree: (i) => ({ type: "livraison_terminee", titre: `Commande #${i.numero} livrée`, message: `${i.livreur ?? "Le livreur"} · ${i.client}, ${i.ville}` }),
  tentative_echouee: (i) => ({ type: "livraison_echec", titre: `Échec de livraison #${i.numero}`, message: `${i.livreur ?? "Le livreur"} · ${i.client}, ${i.ville}${i.raison ? ` · ${i.raison}` : ""}` }),
  annulee: (i) => ({ type: "commande_annulee", titre: `Commande #${i.numero} annulée`, message: `${i.client} · ${i.montant}` }),
  remboursee: (i) => ({ type: "commande_remboursee", titre: `Commande #${i.numero} remboursée`, message: `${i.client} · ${i.montant}` }),
};

const TEXTES_LIVREUR: Partial<Record<EtapeCommande, (i: Infos, lienCourse: string) => { type: string; push: string; titre: string; message: string; whatsapp: string }>> = {
  livreur_assigne: (i, l) => ({ type: "nouvelle_commande", push: "nouvelle_livraison", titre: "Nouvelle livraison assignée", message: `Commande #${i.numero} — ${i.adresse}, ${i.ville}`,
    whatsapp: `🛵 *Nouvelle livraison assignée*\n\nCommande *#${i.numero}* — *${i.boutique}*\n📍 ${i.adresse}, ${i.ville}\n\n👉 Ouvrir la course : ${l}` }),
  livreur_retire: (i) => ({ type: "course_retiree", push: "course_retiree", titre: `Course #${i.numero} retirée`, message: `${i.boutique} a retiré cette course : ne la livre pas.`,
    whatsapp: `⛔ *Course retirée*\n\nLa commande *#${i.numero}* — *${i.boutique}* ne t'est plus confiée.\nNe la livre pas. En cas de doute, contacte la boutique.` }),
  annulee: (i) => ({ type: "course_retiree", push: "course_retiree", titre: `Commande #${i.numero} annulée`, message: `${i.boutique} a annulé cette commande : ne la livre pas.`,
    whatsapp: `⛔ *Course annulée*\n\nLa commande *#${i.numero}* — *${i.boutique}* a été *annulée* par la boutique.\nNe la livre pas. En cas de doute, contacte la boutique.` }),
};

// ─── L'envoi ─────────────────────────────────────────────────────────────────
export interface ResultatEnvoi {
  /** WhatsApp parti tout seul vers le client (false aussi si l'étape n'avait pas de WhatsApp client). */
  clientWhatsappEnvoye: boolean;
  /** Lien wa.me de secours (WhatsApp non parti), renvoyé seulement avec secours "retour". */
  whatsappClientUrl: string | null;
  whatsappLivreurUrl: string | null;
}

type Extra = Record<string, unknown> & {
  acteur?: Contexte["acteur"];
  livreurId?: string | null; // livreur_retire : l'ancien livreur
  remplace?: boolean;
  raison?: string | null;
  especes?: boolean;
  complement?: string | null; // recue : champ personnalisé du formulaire
  /** "retour" : le marchand a cliqué dans l'interface, il reçoit les liens de secours dans la réponse. */
  secours?: "retour" | "relais";
};

/** Point d'entrée des autres modules : ne lève jamais, ne renvoie rien. */
export async function notifierEtapeCommande(p: { commandeId: string; etape: EtapeCommande; extra?: Record<string, unknown> }): Promise<void> {
  await envoyerEtapeCommande(p);
}

/** Même chose, avec les liens WhatsApp de secours (cycle de livraison, interface marchand). */
export async function envoyerEtapeCommande(p: { commandeId: string; etape: EtapeCommande; extra?: Extra }): Promise<ResultatEnvoi> {
  const resultat: ResultatEnvoi = { clientWhatsappEnvoye: false, whatsappClientUrl: null, whatsappLivreurUrl: null };
  try {
    const x: Extra = p.extra ?? {};
    const c = await prisma.commande.findUnique({
      where: { id: p.commandeId },
      include: { tenant: { select: { slug: true, nomBoutique: true, email: true } }, lignes: { select: { nom: true, quantite: true, prix: true } } },
    });
    if (!c) return resultat;
    const livreurId = x.livreurId !== undefined ? x.livreurId : c.livreurId;
    const plan = planifier(p.etape, { commandeId: c.id, acteur: x.acteur, livreurId, remplace: x.remplace, tentative: c.echecCount, livreurToken: c.livreurToken ?? String(c.updatedAt.getTime()) });
    if (!plan.length) return resultat;

    // WhatsApp verrouillé au quota Palier 0 (lib/abonnement.ts) : ni envoi, ni lien de secours.
    const sansWhatsapp = await quotaCommandesAtteint(c.tenantId).catch(() => false);
    const infos: Infos = {
      numero: c.numero, boutique: c.tenant.nomBoutique, client: c.clientNom, ville: c.ville, adresse: c.adresseLivraison,
      lien: c.trackingToken ? await lienBoutique(c.tenant.slug, `/tracking/${c.trackingToken}`).catch(() => "") : "",
      montant: formatMontant(c.montantTotal, c.devise), articles: c.lignes.reduce((n, l) => n + l.quantite, 0),
      livreur: c.livreurNom, code: c.codeLivraison, raison: (x.raison as string) ?? c.echecRaison ?? null, especes: !!x.especes,
      complement: (x.complement as string) ?? null, whatsappCommande: c.methodePaiement === "whatsapp_cod",
    };
    // Payée ou livrée : la facture est émise (enregistrée avec son numéro) et son lien part avec le message.
    if ((p.etape === "paiement_confirme" || p.etape === "livree") && c.trackingToken) {
      const f = await emettreFacture(c.id).catch((e) => { console.error("[facture]", c.numero, e?.message); return null; });
      if (f) infos.facture = { numero: f.numero, lien: await lienBoutique(c.tenant.slug, `/facture/${c.trackingToken}`).catch(() => "") };
    }
    const retour = x.secours === "retour";

    for (const ligne of plan) {
      if (ligne.cle && !(await reserver(ligne.cle, c.id, p.etape, ligne.destinataire))) continue;
      try {
        if (ligne.destinataire === "client") {
          const t = TEXTES_CLIENT[p.etape](infos);
          const avec = (k: Canal) => ligne.canaux.includes(k);
          let atteint = false;
          let url: string | null = null;
          if (avec("whatsapp") && !sansWhatsapp && c.clientTelephone) {
            const texte = `*${t.titre}*\n\n${t.message}`;
            resultat.clientWhatsappEnvoye = await envoyerWhatsApp(c.clientTelephone, texte, c.tenantId).catch(() => false);
            atteint ||= resultat.clientWhatsappEnvoye;
            if (!resultat.clientWhatsappEnvoye) url = buildWhatsAppLink(c.clientTelephone, texte);
          }
          if (avec("sms") && !resultat.clientWhatsappEnvoye && c.clientTelephone) {
            atteint = (await envoyerSMS({ telephone: c.clientTelephone, message: `${t.titre}\n${t.message}`.slice(0, 459) }).catch(() => ({ succes: false }))).succes || atteint;
          }
          if (avec("email") && emailReel(c.clientEmail)) {
            const ok = await (p.etape === "recue"
              ? envoyerConfirmationCommande({ email: c.clientEmail, nom: c.clientNom, numeroCommande: c.numero, montantTotal: c.montantTotal, devise: c.devise, produits: c.lignes, boutique: c.tenant.nomBoutique, lienSuivi: infos.lien || undefined })
              : envoyerEmailTexte({ a: c.clientEmail, repondreA: c.tenant.email || "noreply@axsoafrica.com", boutique: c.tenant.nomBoutique, sujet: t.titre, texte: `Bonjour ${c.clientNom},\n\n${t.message}\n\n${c.tenant.nomBoutique}` })
            ).catch(() => false);
            atteint = ok || atteint;
          }
          if (avec("push")) atteint = (await pousserSuivi(c.id, { ...t, type: p.etape })).envoyes > 0 || atteint;
          if (retour) resultat.whatsappClientUrl = url;
          else if (url && !atteint && RELAIS.has(p.etape)) await relayer(c, "client", url);
        } else if (ligne.destinataire === "marchand") {
          const t = TEXTES_MARCHAND[p.etape]?.(infos);
          if (t) await notifierMarchand({ tenantId: c.tenantId, ...t, lien: `/dashboard/commandes/${c.id}`, commandeId: c.id });
        } else if (livreurId) {
          const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://axsoafrica.com";
          const t = TEXTES_LIVREUR[p.etape]?.(infos, `${appUrl}/livreur/commande/${c.id}`);
          if (!t) continue;
          const n = await prisma.notification.create({ data: { livreurId, type: t.type, titre: t.titre, message: t.message, commandeId: c.id } }).catch(() => null);
          const pousse = n ? (await pousserLivreur(livreurId, { titre: t.titre, message: t.message, lien: "/livreur", type: t.push })).envoyes > 0 : false;
          const tel = (await prisma.livreur.findUnique({ where: { id: livreurId }, select: { telephone: true } }).catch(() => null))?.telephone;
          if (tel && !sansWhatsapp) {
            const parti = await envoyerWhatsApp(tel, t.whatsapp, c.tenantId).catch(() => false);
            const url = parti ? null : buildWhatsAppLink(tel, t.whatsapp);
            if (retour) resultat.whatsappLivreurUrl = url;
            // Une nouvelle course vue nulle part : le marchand reçoit le lien à envoyer lui-même.
            else if (url && !pousse && RELAIS.has(p.etape)) await relayer(c, "livreur", url);
          }
        }
      } catch (e) {
        console.warn(JSON.stringify({ evt: "notif_commande_echec", etape: p.etape, destinataire: ligne.destinataire, message: String((e as Error)?.message ?? e).slice(0, 150) }));
      }
    }
  } catch (e) {
    console.warn(JSON.stringify({ evt: "notif_commande_echec", etape: p.etape, message: String((e as Error)?.message ?? e).slice(0, 150) }));
  }
  return resultat;
}

/** Le client a partagé sa position depuis la page de suivi : le livreur assigné est prévenu une fois. */
export async function prevenirLivreurPositionClient(commandeId: string): Promise<void> {
  try {
    const c = await prisma.commande.findUnique({ where: { id: commandeId }, select: { id: true, numero: true, livreurId: true, clientNom: true } });
    if (!c?.livreurId || !(await reserver(`${c.id}:position_client:livreur:${c.livreurId}`, c.id, "position_client", "livreur"))) return;
    const t = { titre: `Position du client #${c.numero}`, message: `${c.clientNom} a partagé sa position : l'itinéraire est à jour.` };
    await prisma.notification.create({ data: { livreurId: c.livreurId, type: "position_client", ...t, commandeId: c.id } });
    await pousserLivreur(c.livreurId, { ...t, lien: `/livreur/commande/${c.id}`, type: "position_client" });
  } catch (e) {
    console.warn(JSON.stringify({ evt: "notif_commande_echec", etape: "position_client", message: String((e as Error)?.message ?? e).slice(0, 150) }));
  }
}

/** Prend la place dans le journal : faux si cet envoi a déjà eu lieu (clé unique). */
async function reserver(cle: string, commandeId: string, etape: string, destinataire: string): Promise<boolean> {
  try {
    await prisma.notificationEnvoyee.create({ data: { cle, commandeId, etape, destinataire } });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false;
    return true; // journal indisponible (migration pas encore appliquée…) : mieux vaut prévenir deux fois que jamais
  }
}

/** WhatsApp non parti et rien d'autre n'a atteint le destinataire : le marchand reçoit le lien wa.me à envoyer lui-même. */
async function relayer(c: { id: string; tenantId: string; numero: string }, destinataire: "client" | "livreur", url: string) {
  await notifierMarchand({
    tenantId: c.tenantId, type: "whatsapp_a_envoyer", commandeId: c.id, lien: url,
    titre: `WhatsApp à envoyer — #${c.numero}`,
    message: `L'envoi automatique au ${destinataire} n'a pas fonctionné. Touche pour l'envoyer toi-même.`,
  });
}
