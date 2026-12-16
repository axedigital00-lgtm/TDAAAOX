// Config de la VITRINE (server-only) : la config résolue, plus tout ce que le
// Constructeur applique à l'aperçu, pour que la boutique en ligne montre
// exactement la même chose sur TOUTES ses pages :
//  - CSS du design avec les couleurs et polices choisies : chaque rendu du
//    design passe par lib/scope-css.ts::cssDesignPersonnalise ;
//  - en-tête / pied de page tels que modifiés dans le Constructeur (sections
//    des zones En-tête / Pied de page) sur le catalogue, la fiche produit, le
//    panier, la commande et la confirmation — qui gardaient sinon la copie
//    d'origine faite au provisionnement.
// Jamais enregistré en base : calculé à chaque rendu de la vitrine.
import { parse, type HTMLElement as ParsedElement } from "node-html-parser";
import type { BlockNode, ThemeConfig } from "./theme-config";
import { ordonnerParZone, zoneDe, type Zone } from "./block-tree";
import { resolveThemeConfigAsync } from "./theme-config-server";
import { prisma } from "./prisma";
import { prixClient } from "./pricing";
import { formatMontant, slugify, echapperHtml as esc, hrefBoutique } from "./utils";
import { MANIFESTE_LIBRAIRIE } from "./axso-design-manifest";
import { fichierDepuisSlugTheme } from "./axso-design-library";
import { LIBELLE_TYPE } from "./types-numeriques";
import { remplacerTokensCarte } from "./theme-import-clone";
import { corrigerLiensDesign } from "./liens-design";
import { aDiaporama, diaposParDefaut, resoudreDiaporama } from "./diaporama";
import { ratioConversion } from "./devise-convert";
import { affichageVisiteur, arrondir, lireMarches } from "./commerce/marches";
import { deviseVisiteur, paysVisiteur } from "./devise-visiteur";
import { tauxDuJour } from "./taux-change";
import { cookies } from "next/headers";
import { appliquerVisuels } from "./visuels-ia/service";
import { COOKIE_APERCU, lireJetonApercu } from "./builder/apercu";
import { COOKIE_XP, varianteVitrine } from "./builder/experiences";

function htmlEmbeds(node: BlockNode): string {
  if (node.actif === false) return "";
  if (node.type === "embed-html") return node.config?.html || "";
  return (node.children ?? []).map(htmlEmbeds).join("");
}

// ponytail: seules les sections issues du design (embed-html) sont reprises
// sur les autres pages ; un bloc React ajouté dans l'en-tête (ex. « Texte »)
// n'apparaît que sur l'accueil — à rendre côté serveur si le besoin se présente.
function htmlZone(tree: BlockNode[], zone: Zone): string {
  return tree.filter((n) => zoneDe(n) === zone).map(htmlEmbeds).join("");
}

// Remplace ce qui entoure la vue (.view) d'une page du design par l'en-tête et
// le pied de page du Constructeur. Les <svg> de <symbol> d'origine sont gardés :
// la vue peut s'en servir (<use>).
function remplacerChrome(page: string | undefined, entete: string, pied: string): string | undefined {
  if (!page) return page;
  const racine = parse(page);
  const enfants = racine.childNodes.filter((n) => (n as ParsedElement).tagName) as ParsedElement[];
  const iVue = enfants.findIndex((el) => el.classList?.contains("view"));
  if (iVue < 0) return page;
  const defs = enfants.slice(0, iVue).filter((el) => el.tagName.toLowerCase() === "svg").map((el) => el.outerHTML).join("");
  return defs + entete + enfants[iVue].outerHTML + pied;
}

/** En-tête et pied de page du design autour de la vue (.view) d'une page — la fiche produit y insère ses sections. */
export function decouperChrome(page: string | undefined): { avant: string; apres: string } | null {
  if (!page) return null;
  const racine = parse(page);
  const enfants = racine.childNodes.filter((n) => (n as ParsedElement).tagName) as ParsedElement[];
  const iVue = enfants.findIndex((el) => el.classList?.contains("view"));
  if (iVue < 0) return null;
  return {
    avant: enfants.slice(0, iVue).map((el) => el.outerHTML).join(""),
    apres: enfants.slice(iVue + 1).map((el) => el.outerHTML).join(""),
  };
}

export function appliquerConstructeur(cfg: ThemeConfig): ThemeConfig {
  const tree = ordonnerParZone(cfg.builderTree ?? []);
  // Arbre pas encore découpé en zones (Constructeur jamais ouvert) : rien à reporter.
  if (!tree.some((n) => zoneDe(n) !== "template")) return cfg;

  const entete = htmlZone(tree, "header");
  const pied = htmlZone(tree, "footer");
  return {
    ...cfg,
    builderHtmlProduits: remplacerChrome(cfg.builderHtmlProduits, entete, pied),
    builderHtmlProduit: remplacerChrome(cfg.builderHtmlProduit, entete, pied),
    builderHtmlPanierChrome: remplacerChrome(cfg.builderHtmlPanierChrome, entete, pied),
    builderHtmlCheckoutChrome: remplacerChrome(cfg.builderHtmlCheckoutChrome, entete, pied),
    builderHtmlConfirmationChrome: remplacerChrome(cfg.builderHtmlConfirmationChrome, entete, pied),
  };
}

const RE_GRILLE = /id="(homeGrid|plpGrid)"/;

type Catalogue = { cartes: string[]; nb: number; categories: { slug: string; label: string }[]; types: { slug: string; label: string }[] };


// Filtres du catalogue : les designs livrent des catégories inventées
// (« Vêtements, Accessoires, Maison ») dont le script a été retiré à l'import.
// On les reconstruit avec les VRAIES catégories de la boutique, dans le style
// du design ; le filtrage au clic est fait par components/storefront/FiltresCatalogue.tsx.
function reconstruireFiltres(racine: ParsedElement, categories: Catalogue["categories"]) {
  // Convention commune aux designs de la bibliothèque : pastilles `[data-cat]`, « Tout » = data-cat="all".
  racine.querySelectorAll('[data-cat="all"]').forEach((tout) => {
    const conteneur = tout.parentNode as ParsedElement;
    if (!conteneur || conteneur.closest("#plpGrid, #homeGrid")) return;
    if (categories.length < 2) { conteneur.remove(); return; }
    const classe = (tout.getAttribute("class") ?? "").replace(/\bactive\b/, "").trim();
    conteneur.set_content(tout.outerHTML + categories.map((c) => `<div class="${esc(classe)}" data-cat="${esc(c.slug)}">${esc(c.label)}</div>`).join(""));
  });
}

const CARTES_ACCUEIL = 8;

/** Listes « Catégorie » et « Type de produit » (thème KIOSQUE) : valeurs réelles des produits, retirées s'il n'y a pas le choix. */
function remplirListes(racine: ParsedElement, cat: Catalogue) {
  for (const liste of racine.querySelectorAll("select[data-axs-filtre]")) {
    const choix = liste.getAttribute("data-axs-filtre") === "type" ? cat.types : cat.categories;
    if (choix.length < 2) { liste.remove(); continue; }
    const titre = liste.querySelector("option")?.text.trim() ?? "";
    liste.set_content([{ slug: "", label: titre }, ...choix].map((c) => `<option value="${esc(c.slug)}">${esc(c.label)}</option>`).join(""));
  }
}

function remplirGrilles(html: string | undefined, cat: Catalogue): string | undefined {
  if (!html || !RE_GRILLE.test(html)) return html;
  const racine = parse(html);
  // Accueil : les plus récents (tous avec data-axs-tout : l'accueil EST le catalogue) ; catalogue : tous.
  racine.querySelectorAll("#homeGrid").forEach((g) => g.set_content((g.hasAttribute("data-axs-tout") ? cat.cartes : cat.cartes.slice(0, CARTES_ACCUEIL)).join("")));
  racine.querySelectorAll("#plpGrid").forEach((g) => g.set_content(cat.cartes.join("")));
  // Compteur figé dans le design (« 8 pièces ») → vrai nombre, même mot.
  racine.querySelectorAll("#plpCount").forEach((el) => {
    const mot = el.text.trim().match(/^\d+\s+(.+?)s?$/)?.[1];
    if (mot) el.set_content(`${cat.nb} ${mot}${cat.nb > 1 ? "s" : ""}`);
  });
  if (racine.querySelector("#plpGrid")) reconstruireFiltres(racine, cat.categories);
  remplirListes(racine, cat);
  return racine.toString();
}

function remplirGrillesArbre(nodes: BlockNode[], cat: Catalogue): BlockNode[] {
  return nodes.map((n) => ({
    ...n,
    ...(n.type === "embed-html" && n.config?.html ? { config: { ...n.config, html: remplirGrilles(n.config.html, cat) } } : {}),
    ...(n.children ? { children: remplirGrillesArbre(n.children, cat) } : {}),
  }));
}

// Les grilles produits des designs AXSO (accueil #homeGrid, boutique #plpGrid)
// sont figées au provisionnement : on les régénère à chaque rendu avec les
// produits actuels et la DEVISE ACTUELLE de la boutique — sinon un changement
// de pays/devise (ou un nouveau produit) n'apparaît jamais sur la vitrine.
async function rafraichirGrillesProduits(cfg: ThemeConfig, themeId: string, tenantId: string): Promise<ThemeConfig> {
  const tree = cfg.builderTree ?? [];
  if (!RE_GRILLE.test((cfg.builderHtml ?? "") + (cfg.builderHtmlProduits ?? "") + JSON.stringify(tree))) return cfg;
  const [theme, tenant, tous, ordreCategories] = await Promise.all([
    prisma.theme.findUnique({ where: { id: themeId }, select: { slug: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true, devise: true, commissionRate: true, marches: true, statut: true } }),
    // Tous les produits : ceux pas encore validés ne sont montrés que dans une boutique non publiée (voir plus bas).
    prisma.produit.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 500 }), // ponytail: tout le catalogue en HTML, paginer au-delà de 500
    prisma.categorieProduit.findMany({ where: { tenantId }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }], select: { nom: true } }),
  ]);
  // Boutique publiée : produits validés seulement. Non publiée (visible de son équipe seule) : aussi ceux
  // proposés à l'inscription, pour que le marchand voie sa boutique telle qu'elle sera.
  const produits = tous.filter((p) => p.actif || (tenant?.statut !== "active" && !tous.some((x) => x.actif)));
  const fichier = theme ? fichierDepuisSlugTheme(theme.slug) : null;
  // Design de la bibliothèque : carte du manifeste ; boutique complète importée : carte tirée du fichier.
  const carte = cfg.axsoDesignCarteTemplate ?? MANIFESTE_LIBRAIRIE.find((e) => e.fichier === fichier)?.carteTemplate;
  if (!tenant || !carte || produits.length === 0) return cfg;
  const taux = tenant.commissionRate ?? 0.1;
  const [deviseParDefaut, pays, tauxChange] = await Promise.all([deviseVisiteur(tenant.devise), paysVisiteur(), tauxDuJour()]); // prix des cartes dans la devise du visiteur (ou de son marché), aux taux du jour
  const { devise, ratio, arrondi } = affichageVisiteur({ marches: lireMarches(tenant.marches), pays, deviseBoutique: tenant.devise, deviseParDefaut, ratioVers: (d) => ratioConversion(tenant.devise, d, tauxChange) });
  // Filtres : catégories qui ont des produits, dans l'ordre choisi sur la page Catalogue → Catégories.
  const rang = (label: string) => { const i = ordreCategories.findIndex((c) => c.nom === label); return i < 0 ? Infinity : i; };
  const categories = [...new Map(produits.filter((p) => p.categorie?.trim()).map((p) => [slugify(p.categorie!), p.categorie!.trim()])).entries()]
    .map(([slug, label]) => ({ slug, label }))
    .sort((a, b) => rang(a.label) - rang(b.label));
  // Catégorie, prix et rang (nouveautés) sur chaque carte : de quoi filtrer et trier dans le navigateur.
  const cartes = produits.map((p, rang) => {
    const prix = arrondir(Math.round(prixClient(p.prix, taux, p.type) * ratio), arrondi, devise);
    const html = remplacerTokensCarte(carte, { id: p.id, nom: p.nom, prixAffiche: formatMontant(prix, devise), image: p.images[0] ?? null, description: p.description, type: p.type }, tenant.slug);
    return html.replace(/^(\s*<[a-zA-Z0-9]+)/, `$1 data-cat="${esc(slugify(p.categorie ?? ""))}" data-prix="${prix}" data-rang="${rang}" data-type="${esc(slugify(LIBELLE_TYPE[p.type] ?? ""))}"`);
  });
  const types = [...new Set(produits.map((p) => LIBELLE_TYPE[p.type]).filter(Boolean))].map((label) => ({ slug: slugify(label), label }));
  const cat: Catalogue = { cartes, nb: produits.length, categories, types };
  return {
    ...cfg,
    builderHtml: remplirGrilles(cfg.builderHtml, cat),
    builderHtmlProduits: remplirGrilles(cfg.builderHtmlProduits, cat),
    ...(tree.length ? { builderTree: remplirGrillesArbre(tree, cat) } : {}),
  };
}

// Bannière à points de diapositive (lib/diaporama.ts) : réglages résolus posés sur la
// section (config.diaporamaVitrine, jamais enregistré) ; diapositives par défaut tirées
// des produits de la boutique, lus seulement si une telle section n'a pas les siennes.
async function poserDiaporamas(cfg: ThemeConfig, tenantId: string, slug: string | undefined, collections: { slug: string; nom: string; imageUrl: string | null }[]): Promise<ThemeConfig> {
  const tree = cfg.builderTree ?? [];
  const sections = tree.filter((n) => n.type === "section" && n.actif !== false && aDiaporama(n));
  // Constructeur jamais ouvert : accueil rendu d'un bloc (builderHtml), réglages par défaut.
  const accueil = !tree.length && !!cfg.builderHtml && aDiaporama({ id: "accueil", type: "embed-html", config: { html: cfg.builderHtml } });
  if ((!sections.length && !accueil) || !slug) return cfg;
  const defaut = accueil || sections.some((n) => !n.config?.diaporama?.diapos?.length)
    ? diaposParDefaut(await prisma.produit.findMany({ where: { tenantId, actif: true }, orderBy: [{ featured: "desc" }, { createdAt: "desc" }], take: 12, select: { id: true, nom: true, images: true, categorie: true, description: true, featured: true } }), collections)
    : [];
  const resoudre = (d?: Record<string, any>) => resoudreDiaporama(d, defaut, (l) => hrefBoutique(slug, l));
  if (accueil) return { ...cfg, diaporamaAccueil: resoudre() } as ThemeConfig;
  return {
    ...cfg,
    builderTree: tree.map((n) => (sections.includes(n) ? { ...n, config: { ...n.config, diaporamaVitrine: resoudre(n.config?.diaporama) } } : n)),
  };
}

/** À utiliser par toutes les pages de la vitrine à la place de resolveThemeConfigAsync. */
/** Brouillon du Builder IA si ce navigateur a ouvert un lien d'aperçu valide pour CETTE boutique (lib/builder/apercu.ts). */
export async function brouillonEnApercu(tenantId: string): Promise<Record<string, any> | null> {
  try {
    const jeton = (await cookies()).get(COOKIE_APERCU)?.value;
    if (lireJetonApercu(jeton) !== tenantId) return null;
    const b = await prisma.brouillonBoutique.findUnique({ where: { tenantId }, select: { config: true } });
    return (b?.config as Record<string, any>) ?? null;
  } catch { return null; } // hors requête (génération statique) : jamais d'aperçu
}

export async function resolveConfigVitrine(themeId: string, tenantId: string, savedConfig: Record<string, any> = {}): Promise<ThemeConfig> {
  const apercu = await brouillonEnApercu(tenantId);
  // Test A/B (lib/builder/experiences.ts) : variante stable du visiteur, posée sur la version en
  // ligne. Jamais pendant un aperçu (brouillon IA ou cadre du Constructeur) : on y voit exactement sa config.
  const variante = apercu ? null : await (async () => {
    try {
      const c = await cookies();
      return c.get("axso_apercu")?.value === "1" ? null : await varianteVitrine(tenantId, c.get(COOKIE_XP)?.value);
    } catch { return null; }
  })();
  const [cfg, collections, tenant] = await Promise.all([
    resolveThemeConfigAsync(themeId, tenantId, apercu ?? (variante ? { ...savedConfig, ...variante } : savedConfig)),
    // Liens du pied de page vers chaque collection (voir lib/liens-design.ts).
    prisma.collection.findMany({ where: { tenantId, actif: true }, orderBy: { createdAt: "desc" }, select: { slug: true, nom: true, imageUrl: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true, nomBoutique: true, logoUrl: true } }),
  ]);
  const design = await poserDiaporamas(await appliquerVisuels(await rafraichirGrillesProduits(cfg, themeId, tenantId), tenantId), tenantId, tenant?.slug, collections);
  return appliquerConstructeur(corrigerLiensDesign(design, { slug: tenant?.slug, collections, digital: cfg.modeBoutique === "digital", nom: tenant?.nomBoutique, logoUrl: tenant?.logoUrl }));
}
