// Référencement des boutiques publiées : textes de description propres, adresses canoniques, données
// structurées schema.org (Google : prix, stock, avis en étoiles, fil d'Ariane) et plan du site.
// Chaque boutique est référencée sur sa propre adresse (domaine propre, sinon nom.axsoafrica.com).
import { prisma } from "@/lib/prisma";
import { urlBoutique } from "@/lib/utils";

const ORIGINE = process.env.NEXT_PUBLIC_APP_URL || "https://www.axsoafrica.com";

type TenantAdresse = { slug: string; sousDomaineAt?: unknown; customDomain?: string | null; domaineActifAt?: unknown };

/** Adresse absolue d'une page de la boutique (canonique, plan du site, données structurées). */
export const adresse = (t: TenantAdresse, chemin = "") => urlBoutique(t, chemin, ORIGINE);

/** Image en adresse absolue (les moteurs ignorent les chemins relatifs). */
export const imageAbsolue = (src: string | null | undefined) => (!src ? undefined : /^https?:\/\//.test(src) ? src : `${ORIGINE}${src.startsWith("/") ? "" : "/"}${src}`);

/** Texte brut pour une meta description : sans HTML ni Markdown, espaces réduits, coupé au mot (≤ max). */
export function texteSeo(brut: string | null | undefined, max = 160): string {
  const s = String(brut ?? "")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/[*_#>`~]+/g, " ").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const coupe = s.slice(0, max - 1);
  return coupe.slice(0, Math.max(coupe.lastIndexOf(" "), max - 30)).replace(/[\s,;:.–-]+$/, "") + "…";
}

/** Chemin public d'un produit : son slug s'il en a un (adresse lisible), sinon son identifiant. */
export const cheminProduit = (p: { id: string; slug?: string | null }) => `/produits/${p.slug || p.id}`;

/** JSON-LD sûr dans une balise script (« < » échappé). */
export const jsonLd = (o: unknown) => JSON.stringify(o).replace(/</g, "\\u003c");

type ProduitSeo = {
  id: string; slug?: string | null; nom: string; description?: string | null; images: string[]; prix: number;
  stock: number; suivreStock?: boolean; type: string; sku?: string | null; categorie?: string | null;
  /** Avis réels approuvés de la boutique (jamais les témoignages recopiés dans la fiche : invérifiables). */
  avis?: { note: number; titre?: string | null; commentaire?: string | null; auteur?: string | null; date?: Date | string }[];
};

/** Données structurées Product + Offer (+ note moyenne), et fil d'Ariane, pour une fiche produit. */
export function donneesProduit(t: TenantAdresse & { nomBoutique: string; devise: string }, p: ProduitSeo) {
  const url = adresse(t, cheminProduit(p));
  const avis = (p.avis ?? []).filter((a) => a.note >= 1 && a.note <= 5);
  const notes = avis.map((a) => a.note);
  const enStock = p.type !== "physique" || p.suivreStock === false || p.stock > 0;
  const produit = {
    "@context": "https://schema.org", "@type": "Product", name: p.nom, url,
    image: p.images.slice(0, 6).map(imageAbsolue), description: texteSeo(p.description, 500) || p.nom,
    ...(p.sku && { sku: p.sku }), ...(p.categorie && { category: p.categorie }),
    brand: { "@type": "Brand", name: t.nomBoutique },
    offers: {
      "@type": "Offer", url, price: Math.round(p.prix * 100) / 100, priceCurrency: t.devise || "XAF",
      availability: enStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition", seller: { "@type": "Organization", name: t.nomBoutique },
    },
    ...(notes.length && { aggregateRating: { "@type": "AggregateRating", ratingValue: Math.round((notes.reduce((a, b) => a + b, 0) / notes.length) * 10) / 10, reviewCount: notes.length, bestRating: 5, worstRating: 1 } }),
    // Quelques avis rédigés (Google en lit un échantillon) : note, auteur, date, texte.
    ...(avis.some((a) => a.commentaire) && { review: avis.filter((a) => a.commentaire).slice(0, 5).map((a) => ({
      "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: a.note, bestRating: 5, worstRating: 1 },
      author: { "@type": "Person", name: a.auteur || "Client" },
      ...(a.date && { datePublished: new Date(a.date).toISOString().slice(0, 10) }),
      ...(a.titre && { name: texteSeo(a.titre, 110) }), reviewBody: texteSeo(a.commentaire, 500),
    })) }),
  };
  const ariane = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: t.nomBoutique, item: adresse(t) },
      { "@type": "ListItem", position: 2, name: p.nom, item: url },
    ],
  };
  return [produit, ariane];
}

type TenantMeta = TenantAdresse & { nomBoutique: string; statut?: string; metaDescription?: string | null; description?: string | null; categorie?: string | null; adresse?: string | null; pays?: string | null };

/** Nom du pays en français depuis son code (« CM » → « Cameroun »), sinon tel quel. */
function nomPays(pays: string) {
  try { return /^[A-Z]{2}$/.test(pays) ? new Intl.DisplayNames(["fr"], { type: "region" }).of(pays) ?? pays : pays; } catch { return pays; }
}

/** Meta description de la boutique ; jamais vide : repli sur nom + secteur + ville/pays. */
export function descriptionBoutique(t: TenantMeta): string {
  const propre = texteSeo(t.metaDescription || t.description);
  if (propre) return propre;
  // Adresse courte = ville (« Douala ») ; une adresse complète n'a rien à faire dans une description.
  const lieu = [t.adresse && t.adresse.length <= 40 ? t.adresse.trim() : "", t.pays ? nomPays(t.pays) : ""].filter(Boolean).join(", ");
  return texteSeo(`${t.nomBoutique}${t.categorie ? ` : ${t.categorie.toLowerCase()}` : ""}${lieu ? ` à ${lieu}` : ""}. Commandez en ligne, paiement à la livraison ou par Mobile Money.`);
}

/** Métadonnées d'une page de boutique : titre, description (repli), adresse canonique, noindex hors ligne. */
export function metaPageBoutique(t: TenantMeta, chemin: string, titre: string, description?: string | null) {
  return {
    title: titre, description: texteSeo(description) || descriptionBoutique(t),
    alternates: { canonical: adresse(t, chemin) },
    ...(t.statut !== "active" && { robots: { index: false, follow: false } }),
  };
}

/** Données structurées de l'accueil : la boutique (OnlineStore) et le site (WebSite). */
export function donneesBoutique(t: TenantAdresse & { nomBoutique: string; description?: string | null; logoUrl?: string | null; telephone?: string | null; whatsappNumero?: string | null; adresse?: string | null; pays?: string | null }) {
  const url = adresse(t);
  return [
    {
      "@context": "https://schema.org", "@type": "OnlineStore", name: t.nomBoutique, url,
      ...(t.description && { description: texteSeo(t.description, 300) }), ...(t.logoUrl && { logo: imageAbsolue(t.logoUrl), image: imageAbsolue(t.logoUrl) }),
      ...((t.telephone || t.whatsappNumero) && { telephone: t.telephone || t.whatsappNumero }),
      ...((t.adresse || t.pays) && { address: { "@type": "PostalAddress", ...(t.adresse && { streetAddress: t.adresse }), ...(t.pays && { addressCountry: t.pays }) } }),
    },
    // Recherche du catalogue (/produits?q=…) : champ de recherche possible dans les résultats Google.
    { "@context": "https://schema.org", "@type": "WebSite", name: t.nomBoutique, url,
      potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${adresse(t, "/produits")}?q={search_term_string}` }, "query-input": "required name=search_term_string" } },
  ];
}

/** Produits par plan du site : au-delà, /sitemap.xml devient un index de /sitemap.xml?page=N. */
export const PRODUITS_PAR_PLAN = 5000;

type UrlPlan = { loc: string; lastmod?: Date; priorite?: number; images?: string[]; titre?: string };

/** Pages perso publiées et indexables (ni brouillon, ni « accessible par lien », ni noindex). */
export function pagesPersoIndexables(themeConfig: unknown): string[] {
  const pages = ((themeConfig ?? {}) as { pagesPerso?: Record<string, { statut?: string; visibilite?: string; seo?: { noindex?: boolean } }> }).pagesPerso ?? {};
  return Object.entries(pages).filter(([, p]) => p.statut === "publiee" && p.visibilite !== "lien" && !p.seo?.noindex).map(([cle]) => cle);
}

/** Adresses du plan du site, sans base : pages fixes (page 1 seulement) puis produits de la page. */
export function urlsBoutique(
  t: TenantAdresse & { updatedAt: Date; themeConfig?: unknown },
  d: { produits: { id: string; slug?: string | null; updatedAt: Date; images: string[]; nom: string }[]; collections: { slug: string; createdAt: Date }[]; premierePage: boolean },
): UrlPlan[] {
  // Accueil et catalogue changent avec le dernier produit modifié.
  const recent = d.produits.reduce((m, p) => (p.updatedAt > m ? p.updatedAt : m), t.updatedAt);
  const fixes: UrlPlan[] = !d.premierePage ? [] : [
    { loc: adresse(t), lastmod: recent, priorite: 1 },
    { loc: adresse(t, "/produits"), lastmod: recent, priorite: 0.7 },
    ...d.collections.map((c) => ({ loc: adresse(t, `/collections/${c.slug}`), lastmod: c.createdAt, priorite: 0.6 })),
    ...pagesPersoIndexables(t.themeConfig).map((cle) => ({ loc: adresse(t, `/p/${cle}`), lastmod: t.updatedAt, priorite: 0.5 })),
    // À propos et Contact s'affichent toujours (repli sur la section « Notre histoire » et les coordonnées).
    { loc: adresse(t, "/a-propos"), lastmod: t.updatedAt, priorite: 0.4 },
    { loc: adresse(t, "/contact"), lastmod: t.updatedAt, priorite: 0.3 },
  ];
  return [
    ...fixes,
    ...d.produits.map((p) => ({ loc: adresse(t, cheminProduit(p)), lastmod: p.updatedAt, priorite: 0.8, images: p.images.slice(0, 5).map(imageAbsolue).filter((i): i is string => !!i), titre: p.nom })),
  ];
}

/** Pages publiques d'une boutique en ligne pour son plan du site (page N : 5 000 produits). Null si pas en ligne. */
export async function pagesBoutique(slug: string, page = 1, avecProduits = true) {
  const t = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, slug: true, statut: true, customDomain: true, domaineActifAt: true, sousDomaineAt: true, updatedAt: true, themeConfig: true } });
  if (!t || t.statut !== "active") return null;
  const actifs = { tenantId: t.id, actif: true };
  const [produits, nbProduits, collections] = await Promise.all([
    avecProduits ? prisma.produit.findMany({ where: actifs, select: { id: true, slug: true, updatedAt: true, images: true, nom: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * PRODUITS_PAR_PLAN, take: PRODUITS_PAR_PLAN }) : [],
    prisma.produit.count({ where: actifs }),
    page === 1 ? prisma.collection.findMany({ where: actifs, select: { slug: true, createdAt: true }, take: 1000 }) : [],
  ]);
  return { tenant: t, nbPlans: Math.max(1, Math.ceil(nbProduits / PRODUITS_PAR_PLAN)), urls: urlsBoutique(t, { produits, collections, premierePage: page === 1 }) };
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Plan du site XML (avec images produit). */
export const xmlUrlset = (urls: UrlPlan[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.map((u) => [
    "<url>", `<loc>${xml(u.loc)}</loc>`, u.lastmod ? `<lastmod>${u.lastmod.toISOString()}</lastmod>` : "", u.priorite ? `<priority>${u.priorite.toFixed(1)}</priority>` : "",
    ...(u.images ?? []).map((i) => `<image:image><image:loc>${xml(i)}</image:loc>${u.titre ? `<image:title>${xml(u.titre)}</image:title>` : ""}</image:image>`),
    "</url>",
  ].join("")).join("\n")}\n</urlset>\n`;

/** Index de plans du site XML. */
export const xmlIndex = (plans: { loc: string; lastmod?: Date }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${plans.map((p) => `<sitemap><loc>${xml(p.loc)}</loc>${p.lastmod ? `<lastmod>${p.lastmod.toISOString()}</lastmod>` : ""}</sitemap>`).join("\n")}\n</sitemapindex>\n`;

export const reponseXml = (corps: string) => new Response(corps, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });

/** Pages privées d'une boutique, jamais référencées. */
export const PAGES_PRIVEES = ["/panier", "/checkout", "/paiement", "/mon-compte", "/commande-confirmee", "/confirmation", "/facture", "/tracking", "/wishlist", "/devis", "/livreur", "/formation", "/certificat"];
