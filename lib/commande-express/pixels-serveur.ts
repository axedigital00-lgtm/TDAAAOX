// Conversions envoyées depuis le serveur (Meta Conversions API, TikTok Events API) pour Releasit COD
// AXSO : plus fiables que le navigateur (bloqueurs, iOS), dédupliquées avec le pixel navigateur par le même
// identifiant d'événement (le n° de commande). Données personnelles hachées en SHA-256, jetons chiffrés.
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chiffrer, dechiffrer } from "@/lib/chiffrement";
import { listePixels } from "@/lib/pixels";
import { normaliserTelephone } from "@/lib/devise-convert";

// Chez Meta comme chez TikTok, chaque pixel (jeu de données) a son propre jeton d'accès : un jeton par pixel
// (metaJetons / tiktokJetons, indexés par ID de pixel). L'ancien jeton unique (metaToken / tiktokToken) reste
// lu et sert de jeton commun aux pixels sans jeton propre (un utilisateur système Meta couvre plusieurs pixels).
export type Reseau = "meta" | "tiktok";
export type ReglagesPixels = {
  metaToken?: string; tiktokToken?: string; metaJetons?: Record<string, string>; tiktokJetons?: Record<string, string>;
  metaTestCode?: string; modePurchase?: "creation" | "confirmation";
};
export type MajPixels = {
  metaToken?: string; tiktokToken?: string; metaJetons?: Record<string, string>; tiktokJetons?: Record<string, string>;
  metaTestCode?: string; modePurchase?: string;
};

const sha = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");
const clair = (v?: string) => (v ? dechiffrer(v) ?? undefined : undefined);
const jetonsClairs = (m: unknown) => Object.fromEntries(Object.entries(m && typeof m === "object" ? m as Record<string, string> : {})
  .map(([k, v]) => [k, clair(v)]).filter((x): x is [string, string] => !!x[1]));

/** Réglages lus, jetons déchiffrés (jamais renvoyés au navigateur). */
export function lirePixels(brut: unknown): ReglagesPixels {
  const r = (brut ?? {}) as ReglagesPixels;
  return {
    ...r, metaToken: clair(r.metaToken), tiktokToken: clair(r.tiktokToken), metaJetons: jetonsClairs(r.metaJetons), tiktokJetons: jetonsClairs(r.tiktokJetons),
    modePurchase: r.modePurchase === "confirmation" ? "confirmation" : "creation",
  };
}

/** Jeton à utiliser pour un pixel : le sien, sinon le jeton commun. */
export const jetonPixel = (p: ReglagesPixels, reseau: Reseau, pixel: string) =>
  (reseau === "meta" ? p.metaJetons?.[pixel] ?? p.metaToken : p.tiktokJetons?.[pixel] ?? p.tiktokToken) || undefined;

/** Au moins un jeton (commun ou par pixel) enregistré. */
export const aDesJetons = (p: ReglagesPixels) =>
  !!(p.metaToken || p.tiktokToken || Object.keys(p.metaJetons ?? {}).length || Object.keys(p.tiktokJetons ?? {}).length);

/** Enregistrement : un jeton vide garde l'ancien, « - » l'efface (jeton commun comme jeton d'un pixel). */
export function ecrirePixels(avant: unknown, maj: MajPixels): Prisma.InputJsonValue {
  const a = (avant ?? {}) as ReglagesPixels;
  const jeton = (nouveau: string | undefined, ancien: string | undefined) => nouveau === "-" ? undefined : nouveau?.trim() ? chiffrer(nouveau.trim()) : ancien;
  const jetons = (nouveaux: Record<string, string> | undefined, anciens: Record<string, string> | undefined) => {
    const m = { ...(anciens ?? {}) };
    for (const [pixel, v] of Object.entries(nouveaux ?? {})) { const j = jeton(v, m[pixel]); if (j) m[pixel] = j; else delete m[pixel]; }
    return Object.keys(m).length ? m : undefined;
  };
  return JSON.parse(JSON.stringify({
    metaToken: jeton(maj.metaToken, a.metaToken), tiktokToken: jeton(maj.tiktokToken, a.tiktokToken),
    metaJetons: jetons(maj.metaJetons, a.metaJetons), tiktokJetons: jetons(maj.tiktokJetons, a.tiktokJetons),
    metaTestCode: maj.metaTestCode === undefined ? a.metaTestCode : maj.metaTestCode.trim() || undefined,
    modePurchase: maj.modePurchase === "confirmation" ? "confirmation" : maj.modePurchase === "creation" ? "creation" : a.modePurchase ?? "creation",
  }));
}

type Evenement = {
  numero: string; montant: number; devise: string; telephone: string; pays?: string | null; nom: string; ville?: string | null;
  url?: string; ip?: string | null; userAgent?: string | null; fbclid?: string; ttclid?: string; produitIds: string[]; quand?: Date;
};

/** Corps Meta Conversions API (testé à part, sans réseau). */
export function corpsMeta(e: Evenement, testCode?: string) {
  const tel = normaliserTelephone(e.telephone, e.pays)?.replace(/\D/g, "");
  const [prenom, ...reste] = e.nom.trim().split(/\s+/);
  const quand = Math.floor((e.quand ?? new Date()).getTime() / 1000);
  return {
    data: [{
      event_name: "Purchase", event_time: quand, event_id: e.numero, action_source: "website", ...(e.url && { event_source_url: e.url }),
      user_data: {
        ...(tel && { ph: [sha(tel)] }), ...(prenom && { fn: [sha(prenom)] }), ...(reste.length && { ln: [sha(reste.join(" "))] }),
        ...(e.ville && { ct: [sha(e.ville.replace(/\s+/g, ""))] }), ...(e.pays && { country: [sha(e.pays.slice(0, 2))] }),
        ...(e.fbclid && { fbc: `fb.1.${quand * 1000}.${e.fbclid}` }), ...(e.ip && { client_ip_address: e.ip }), ...(e.userAgent && { client_user_agent: e.userAgent }),
      },
      custom_data: { value: e.montant, currency: e.devise, content_ids: e.produitIds, content_type: "product" },
    }],
    ...(testCode && { test_event_code: testCode }),
  };
}

/** Corps TikTok Events API 1.3. */
export function corpsTiktok(pixel: string, e: Evenement) {
  const tel = normaliserTelephone(e.telephone, e.pays);
  return {
    event_source: "web", event_source_id: pixel,
    data: [{
      event: "CompletePayment", event_time: Math.floor((e.quand ?? new Date()).getTime() / 1000), event_id: e.numero,
      user: { ...(tel && { phone: sha(tel) }), ...(e.ttclid && { ttclid: e.ttclid }), ...(e.ip && { ip: e.ip }), ...(e.userAgent && { user_agent: e.userAgent }) },
      properties: { value: e.montant, currency: e.devise, content_type: "product", contents: e.produitIds.map((id) => ({ content_id: id })) },
      ...(e.url && { page: { url: e.url } }),
    }],
  };
}

async function poster(url: string, corps: unknown, entetes: Record<string, string> = {}) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...entetes }, body: JSON.stringify(corps), signal: AbortSignal.timeout(10_000) });
    const texte = (await r.text()).slice(0, 300);
    // TikTok répond 200 avec un code d'erreur dans le corps.
    const ok = r.ok && !/"code":\s*[1-9]/.test(texte);
    return { ok, detail: ok ? undefined : texte };
  } catch (err) { return { ok: false, detail: (err as Error).message.slice(0, 200) }; }
}

export type ResultatPixel = { ok: boolean; detail?: string; at: string };

/** Envoie l'achat à chaque pixel qui a un jeton (le sien ou le commun), en parallèle : même event_id partout
 *  (déduplication), un échec n'empêche pas les autres. Résultat par pixel, clé « meta:ID » / « tiktok:ID ». */
export async function envoyerAuxPixels(pixels: Record<Reseau, string[]>, p: ReglagesPixels, e: Evenement, seul?: { reseau: Reseau; pixel: string }) {
  const at = new Date().toISOString();
  const envois = (["meta", "tiktok"] as const).flatMap((reseau) => pixels[reseau]
    .filter((pixel) => !seul || (seul.reseau === reseau && seul.pixel === pixel))
    .flatMap((pixel) => {
      const jeton = jetonPixel(p, reseau, pixel);
      if (!jeton) return [];
      const envoi = reseau === "meta"
        ? poster(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(jeton)}`, corpsMeta(e, p.metaTestCode))
        : poster("https://business-api.tiktok.com/open_api/v1.3/event/track/", corpsTiktok(pixel, e), { "Access-Token": jeton });
      return [envoi.then((r) => [`${reseau}:${pixel}`, { ...r, at }] as const)];
    }));
  return Object.fromEntries(await Promise.all(envois)) as Record<string, ResultatPixel>;
}

/** Envoie l'achat aux pixels de la boutique (tous, ou un seul pour le test) ; rien si aucun jeton. */
export async function envoyerAchat(tenantId: string, e: Evenement, seul?: { reseau: Reseau; pixel: string }) {
  const [tenant, reglages] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { metaPixelId: true, tiktokPixelId: true } }),
    prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { pixelsServeur: true } }),
  ]);
  return envoyerAuxPixels({ meta: listePixels(tenant?.metaPixelId), tiktok: listePixels(tenant?.tiktokPixelId) }, lirePixels(reglages?.pixelsServeur), e, seul);
}

/** Achat d'une commande Releasit, à la création ou à la confirmation selon le réglage du marchand. */
export async function envoyerAchatCommande(tenantId: string, ficheId: string, moment: "creation" | "confirmation", contexte: { ip?: string | null; userAgent?: string | null } = {}) {
  const r = await prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { pixelsServeur: true } });
  const p = lirePixels(r?.pixelsServeur);
  if (!aDesJetons(p) || p.modePurchase !== moment) return null;
  const fiche = await prisma.commandeExpress.findFirst({ where: { id: ficheId, tenantId }, select: { id: true, commandeId: true, source: true, pixels: true } });
  if (!fiche?.commandeId || (fiche.pixels as { envoye?: boolean } | null)?.envoye) return null;
  const c = await prisma.commande.findFirst({ where: { id: fiche.commandeId, tenantId }, select: { numero: true, montantTotal: true, devise: true, clientTelephone: true, clientNom: true, ville: true, pays: true, createdAt: true, lignes: { select: { produitId: true } } } });
  if (!c) return null;
  const s = (fiche.source ?? {}) as Record<string, string>;
  const resultats = await envoyerAchat(tenantId, {
    numero: c.numero, montant: c.montantTotal, devise: c.devise, telephone: c.clientTelephone, pays: c.pays, nom: c.clientNom, ville: c.ville,
    url: s.page, fbclid: s.fbclid, ttclid: s.ttclid, produitIds: c.lignes.map((l) => l.produitId), ip: contexte.ip, userAgent: contexte.userAgent,
  });
  await prisma.commandeExpress.update({ where: { id: fiche.id }, data: { pixels: { envoye: true, moment, resultats } as Prisma.InputJsonValue } });
  return resultats;
}
