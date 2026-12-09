// IndexNow : prévient Bing, Yandex, Seznam, Naver… dès qu'une page de boutique change (Google ne s'en
// sert pas : il lit les plans du site). Clé dans INDEXNOW_KEY ; absente ou invalide, rien n'est envoyé.
// La clé est servie à la racine de chaque hôte, /{clé}.txt (proxy.ts) : www, sous-domaines, domaines perso.
// Déclenché par lib/prisma.ts à chaque écriture visible d'un produit ou d'une boutique : jamais bloquant
// (after()), jamais d'erreur visible pour le marchand.
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { adresse, cheminProduit, pagesBoutique } from "@/lib/seo-boutique";

const ORIGINE = process.env.NEXT_PUBLIC_APP_URL || "https://www.axsoafrica.com";
const MAX_PAR_LOT = 10_000; // limite du protocole
const DIX_MINUTES = 10 * 60_000;

/** Clé IndexNow (8 à 128 caractères : lettres, chiffres, tirets), sinon null. */
export function cleIndexNow(): string | null {
  const c = process.env.INDEXNOW_KEY?.trim();
  return c && /^[a-zA-Z0-9-]{8,128}$/.test(c) ? c : null;
}

/** Lots à envoyer : un par hôte (le protocole l'impose), 10 000 adresses au plus, https seulement. */
export function lotsParHote(urls: string[], cle: string) {
  const parHote = new Map<string, string[]>();
  for (const u of new Set(urls)) {
    let hote: string;
    try { const x = new URL(u); if (x.protocol !== "https:") continue; hote = x.host; } catch { continue; }
    parHote.set(hote, [...(parHote.get(hote) ?? []), u]);
  }
  return [...parHote].flatMap(([host, liste]) =>
    Array.from({ length: Math.ceil(liste.length / MAX_PAR_LOT) }, (_, i) => ({ host, key: cle, keyLocation: `https://${host}/${cle}.txt`, urlList: liste.slice(i * MAX_PAR_LOT, (i + 1) * MAX_PAR_LOT) })));
}

// ponytail: dédoublonnage en mémoire, par instance (un isolat Workers l'oublie) ; table partagée si les moteurs se plaignent.
const recents = new Map<string, number>();

/** Adresses pas encore envoyées depuis 10 min (et marquées comme envoyées). */
export function nonEnvoyees(urls: string[], maintenant = Date.now()): string[] {
  for (const [u, t] of recents) if (maintenant - t >= DIX_MINUTES) recents.delete(u);
  return urls.filter((u) => !recents.has(u) && !!recents.set(u, maintenant));
}

/** Envoie les adresses ; vrai si au moins un lot a été accepté (200/202). */
export async function envoyerIndexNow(urls: string[]): Promise<boolean> {
  const cle = cleIndexNow();
  if (!cle) return false;
  let ok = false;
  for (const lot of lotsParHote(nonEnvoyees(urls), cle)) {
    const r = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(lot), signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (r?.ok) ok = true;
    else console.warn(`[indexnow] ${lot.host} : ${r ? r.status : "injoignable"}`);
  }
  return ok;
}

/**
 * Signale les pages d'une boutique EN LIGNE : `chemins` précis, « pages » (tout sauf les produits)
 * ou « tout » (pages + produits, plus l'annuaire). Retient la date du dernier envoi réussi.
 */
export async function signalerBoutique(ref: { id: string } | { slug: string }, quoi: string[] | "pages" | "tout") {
  if (!cleIndexNow()) return;
  const t = await prisma.tenant.findUnique({ where: ref as { id: string }, select: { id: true, slug: true, statut: true, customDomain: true, domaineActifAt: true, sousDomaineAt: true } });
  if (!t || t.statut !== "active") return;
  // ponytail: « tout » = première page du plan (5 000 produits) ; les suivants sont lus par les moteurs via le plan du site.
  const urls = Array.isArray(quoi)
    ? quoi.map((c) => adresse(t, c))
    : [...((await pagesBoutique(t.slug, 1, quoi === "tout"))?.urls.map((u) => u.loc) ?? []), ...(quoi === "tout" ? [`${ORIGINE}/boutiques`] : [])];
  // Requête brute : ne touche pas updatedAt (lastmod du plan du site).
  if (urls.length && (await envoyerIndexNow(urls))) await prisma.$executeRaw`UPDATE "Tenant" SET "indexNowAt" = NOW() WHERE "id" = ${t.id}`;
}

/** Après la réponse si possible (after), sinon tout de suite sans attendre (cron, script). */
function planifier(tache: () => Promise<unknown>) {
  const t = () => tache().catch((e) => console.warn("[indexnow]", e?.message ?? e));
  try { after(t); } catch { void t(); }
}

// Champs dont la modification change une page publique. Le stock seul n'en fait pas partie :
// une vente ne déclenche pas d'envoi (les moteurs relisent la page à leur rythme).
const CHAMPS_PRODUIT = new Set(["nom", "slug", "description", "prix", "prixCompare", "images", "videos", "actif", "metaTitle", "metaDesc", "ogImage", "categorie", "faq", "marque", "type", "visibleListage"]);
const CHAMPS_ADRESSE = new Set(["statut", "customDomain", "domaineActifAt", "sousDomaineAt"]);
const CHAMPS_BOUTIQUE = new Set([...CHAMPS_ADRESSE, "themeConfig", "nomBoutique", "description", "metaTitle", "metaDescription", "logoUrl", "bannerUrl"]);

/** Ce qu'une écriture Prisma doit signaler (null : rien). Pur, pour les tests. */
export function aSignaler(modele: "produit" | "tenant", operation: string, args: any, resultat: any):
  | { produitId: string; produit?: { tenantId: string; id: string; slug?: string | null } }
  | { boutique: { id: string } | { slug: string }; quoi: "pages" | "tout" }
  | null {
  const cles = Object.keys(args?.data ?? args?.update ?? {});
  if (modele === "produit") {
    if (!["create", "update", "upsert", "delete"].includes(operation)) return null; // ponytail: createMany/updateMany (imports, ventes) non suivis
    if (operation === "update" && !cles.some((c) => CHAMPS_PRODUIT.has(c))) return null;
    const id = resultat?.id ?? args?.where?.id;
    if (!id) return null;
    return { produitId: id, ...(resultat?.tenantId && { produit: { tenantId: resultat.tenantId, id, slug: resultat.slug } }) };
  }
  if (!["update", "updateMany", "upsert"].includes(operation) || !cles.some((c) => CHAMPS_BOUTIQUE.has(c))) return null;
  if (operation === "updateMany" && !resultat?.count) return null;
  const quoi = cles.some((c) => CHAMPS_ADRESSE.has(c)) ? "tout" : "pages";
  const id = resultat?.id ?? args?.where?.id;
  if (typeof id === "string") return { boutique: { id }, quoi };
  return typeof args?.where?.slug === "string" ? { boutique: { slug: args.where.slug }, quoi } : null;
}

/** Appelé par lib/prisma.ts après chaque écriture sur Produit ou Tenant. */
export function apresEcriture(modele: "produit" | "tenant", operation: string, args: unknown, resultat: unknown) {
  if (!cleIndexNow()) return;
  const s = aSignaler(modele, operation, args, resultat);
  if (!s) return;
  if ("boutique" in s) return planifier(() => signalerBoutique(s.boutique, s.quoi));
  planifier(async () => {
    // Résultat partiel (select) : on relit le produit. Supprimé et introuvable : rien à faire.
    const p = s.produit ?? (await prisma.produit.findUnique({ where: { id: s.produitId }, select: { id: true, slug: true, tenantId: true } }));
    if (p) await signalerBoutique({ id: p.tenantId }, [cheminProduit(p)]);
  });
}
