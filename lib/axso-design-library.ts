// ─── Bibliothèque AXSO Design (Templates/*.html) — provisionnement ────────────
// Devient LE système de thèmes d'AXSO — remplace progressivement les 16
// anciens thèmes classiques/premium (voir plan de migration). Provisionne
// une vraie boutique à partir d'un des designs de référence, via le
// pipeline de clonage de lib/theme-import-clone.ts. Le manifeste lui-même
// (données pures, importable côté client) vit dans lib/axso-design-manifest.ts
// — CE fichier lit `fs` (Templates/*.html) et écrit en base (prisma), donc
// server-only : ne jamais l'importer depuis un composant "use client".
import { lireTemplate } from "./templates-design";
import { prisma } from "./prisma";
import { ajouterEmplacements, nomsUnivers, poserVisuels, releverTextes, type AnciensTextes } from "./visuels-ia/design";
import { demanderTextes, enregistrerFiche, ficheBoutique } from "./visuels-ia/service";
import { resolveThemeConfig, type ThemeConfig } from "./theme-config";
import { prixClient } from "./pricing";
import { formatMontant } from "./utils";
import { appliquerNouveauTheme } from "./theme-config";
import { resolveThemeConfigAsync } from "./theme-config-server";
import { MANIFESTE_LIBRAIRIE, selectionnerGabaritLibrairie, choisir4Themes, designsPour, DESIGN_DIGITAL, type EntreeLibrairie } from "./axso-design-manifest";
import {
  extraireVuesLibrairie,
  injecterGrilleLibrairie,
  personnaliserAccueilLibrairie,
  type ProduitPourClone,
} from "./theme-import-clone";

export { MANIFESTE_LIBRAIRIE, designsPour, selectionnerGabaritLibrairie, type EntreeLibrairie };

// Construit le mapping couleurs ThemeConfig → noms de variables CSS en
// comparant les valeurs hex du manifeste aux valeurs de `:root{}` dans le HTML
// brut du template. Stocké une fois dans Theme.config à la provision pour que
// ImportedLiteralHomePage puisse injecter des surcharges précises.
function parseCssVarMapping(
  htmlBrut: string,
  couleurs: EntreeLibrairie["couleurs"],
): Record<string, string> {
  const rootMatch = htmlBrut.match(/:root\s*\{([^}]*)\}/);
  if (!rootMatch) return {};
  const cssVars: Record<string, string> = {};
  for (const decl of rootMatch[1].split(";")) {
    const m = decl.match(/--([a-z0-9-]+)\s*:\s*(#[a-fA-F0-9]{3,6})/i);
    if (m) cssVars[m[1]] = m[2].toLowerCase();
  }
  const mapping: Record<string, string> = {};
  for (const [key, value] of Object.entries(couleurs)) {
    if (!value) continue;
    const lower = value.toLowerCase();
    const found = Object.keys(cssVars)
      .filter((v) => cssVars[v] === lower)
      .map((v) => `--${v}`);
    if (found.length > 0) mapping[key] = found.join(",");
  }
  return mapping;
}

// Provisionne une vraie boutique à partir de la bibliothèque : lit le
// fichier source, clone la grille (accueil + boutique) avec les vrais
// produits du marchand, construit le ThemeConfig complet, crée le Theme en
// base. Ne bind PAS la fiche produit ici (elle se lie à chaque requête —
// voir lierProduitLibrairieAuGabarit, appelée depuis
// app/(storefront)/[slug]/produits/[id]/page.tsx).
export async function provisionerThemeDepuisLibrairie(params: {
  tenantId: string;
  categorie: string;
  produits: ProduitPourClone[];
  slug: string;
  nomBoutique?: string;
  // Force un design précis (ex. "aube-site") plutôt que de le déduire de
  // `categorie` — utilisé quand le marchand choisit lui-même un design dans
  // la galerie (voir app/api/themes/provisionner). `categorie` reste requis
  // dans ce cas pour construire le reste du ThemeConfig (socle structurel).
  fichier?: string;
  // Changement de design : textes de l'ancien design, repris sur le nouveau (voir appliquerDesign).
  anciens?: AnciensTextes;
}): Promise<{ id: string }> {
  const { tenantId, categorie, produits, slug, nomBoutique, anciens } = params;
  // Textes de démonstration de l'accueil remplacés par ceux de la boutique (voir personnaliserAccueilLibrairie).
  const boutique_ = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { nomBoutique: true, categorie: true, description: true, themeConfig: true } });
  // Boutique digitale : un seul thème, quel que soit le design demandé ; une boutique physique ne peut pas l'avoir.
  const digitale = (boutique_?.themeConfig as { modeBoutique?: string } | null)?.modeBoutique === "digital";
  const fichier = digitale ? DESIGN_DIGITAL : params.fichier === DESIGN_DIGITAL ? undefined : params.fichier;
  const entree = fichier
    ? MANIFESTE_LIBRAIRIE.find((e) => e.fichier === fichier) ?? selectionnerGabaritLibrairie(categorie)
    : selectionnerGabaritLibrairie(categorie);
  const htmlBrut = lireTemplate(entree.fichier);
  if (htmlBrut == null) throw new Error(`Bibliothèque AXSO Design : modèle ${entree.fichier} introuvable.`);
  const vues = extraireVuesLibrairie({ htmlBrut, slug });
  if (!vues) throw new Error(`Bibliothèque AXSO Design : ${entree.fichier} ne suit pas la convention à 6 vues attendue.`);

  const h = anciens?.hero;
  const accueil = personnaliserAccueilLibrairie(vues.home, {
    nom: h?.titre || boutique_?.nomBoutique || nomBoutique || entree.nom, accroche: h?.surtitre || boutique_?.categorie,
    description: h?.paragraphe || boutique_?.description, bouton: h?.bouton,
  }, !!entree.accueilComplet);
  // Images d'exemple → emplacements de la boutique, remplis par ses images IA (lib/visuels-ia).
  const fiche = await ficheBoutique(tenantId);
  const ctx = { tenantId, couleurs: entree.couleurs, univers: nomsUnivers(fiche) };
  const poser = (html: string) => poserVisuels(html, ctx);
  vues.chromeAvant = poser(vues.chromeAvant);
  vues.chromeApres = poser(vues.chromeApres);
  const accueilPose = entree.digital ? accueil : poser(entree.accueilComplet ? accueil : ajouterEmplacements(accueil, ctx));
  const home = injecterGrilleLibrairie({ vueHtml: accueilPose, idConteneur: "homeGrid", carteTemplate: entree.carteTemplate, produits, slug });
  const boutique = injecterGrilleLibrairie({ vueHtml: poser(vues.boutique), idConteneur: "plpGrid", carteTemplate: entree.carteTemplate, produits, slug });

  // Socle structurel (sections/animations/etc. — types requis par
  // ThemeConfig, non fournis par le clonage) : réutilise resolveThemeConfig
  // comme le fait déjà l'import manuel (app/api/themes/importer/route.ts).
  const base = resolveThemeConfig("terre-et-or");
  const axsoDesignCssVarMapping = parseCssVarMapping(htmlBrut, entree.couleurs);
  const config: ThemeConfig = {
    ...base,
    colors: { ...base.colors, ...entree.couleurs },
    fonts: { ...base.fonts, ...entree.polices },
    axsoDesignCssVarMapping,
    builderCss: vues.css,
    builderHtml: vues.chromeAvant + home + vues.chromeApres,
    builderHtmlProduits: vues.chromeAvant + boutique + vues.chromeApres,
    builderHtmlProduit: vues.chromeAvant + poser(vues.produit) + vues.chromeApres, // gabarit non lié — voir lierProduitLibrairieAuGabarit
    builderHtmlPanierChrome: vues.chromeAvant + vues.panier + vues.chromeApres,
    builderHtmlCheckoutChrome: vues.chromeAvant + vues.commande + vues.chromeApres,
    builderHtmlConfirmationChrome: vues.chromeAvant + vues.confirmation + vues.chromeApres,
    axsoDesignSelecteurVisuelPdp: entree.selecteurVisuelPdp,
    axsoDesignPolices: entree.polices,
  } as ThemeConfig;

  // Pas de doublon : ne garde que le design en cours (encore référencé par
  // tenant.themeId jusqu'à ce que l'appelant bascule sur le nouveau).
  // designsOrigine d'abord : il peut lire le plus ancien design.
  await designsOrigine(tenantId);
  const actuel = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { themeId: true } });
  await supprimerThemesDesignInactifs(tenantId, actuel?.themeId ?? null);

  const theme = await prisma.theme.create({
    data: {
      tenantId,
      nom: entree.nom,
      slug: `axso-design-${entree.fichier.replace(".html", "")}-${Date.now()}`,
      badge: "AXSO Design",
      description: nomBoutique ? `Design ${entree.nom} — ${nomBoutique}` : `Design ${entree.nom}`,
      config: config as any,
      actif: true,
    },
  });

  // Textes du nouveau design adaptés à la boutique, en arrière-plan ; images manquantes mises en file.
  if (fiche) await demanderTextes(tenantId, anciens).catch(() => {});
  return { id: theme.id };
}

// Variante pratique pour les points d'entrée qui créent/migrent une boutique
// (inscription, création manuelle, onboarding IA, migration des boutiques
// existantes) : relit les vrais produits déjà en base pour ce tenant (le cas
// échéant — une inscription simple n'en a encore aucun, la grille reste
// alors vide comme le ferait un thème classique fraîchement créé) plutôt que
// d'obliger chaque appelant à reformater lui-même prix/devise/description.
export async function provisionerThemeInitial(params: {
  tenantId: string;
  categorie: string;
  slug: string;
  nomBoutique?: string;
  devise: string;
  commissionRate?: number;
  fichier?: string;
  anciens?: AnciensTextes;
}): Promise<{ id: string }> {
  const { tenantId, categorie, slug, nomBoutique, devise, commissionRate, fichier, anciens } = params;
  const produitsDb = await prisma.produit.findMany({
    where: { tenantId, actif: true },
    orderBy: { createdAt: "desc" },
    take: 24,
  });
  const taux = commissionRate ?? 0.1;
  const produits: ProduitPourClone[] = produitsDb.map((p) => ({
    id: p.id,
    nom: p.nom,
    prixAffiche: formatMontant(prixClient(p.prix, taux, p.type), devise),
    image: p.images[0] ?? null,
    description: p.description,
    type: p.type,
  }));
  return provisionerThemeDepuisLibrairie({ tenantId, categorie, produits, slug, nomBoutique, fichier, anciens });
}

// ─── Designs proposés & doublons ───────────────────────────────────────────────
const PREFIXE_SLUG_DESIGN = "axso-design-";

/** "axso-design-aube-site-1726…" → "aube-site.html" (convention de provisionerThemeDepuisLibrairie). */
export function fichierDepuisSlugTheme(slug: string): string | null {
  if (!slug.startsWith(PREFIXE_SLUG_DESIGN)) return null;
  return slug.slice(PREFIXE_SLUG_DESIGN.length).replace(/-\d+$/, "") + ".html";
}

/**
 * Les 4 designs proposés par Stella à l'inscription (les 18 restent tous
 * applicables ensuite). Enregistrés dans themeConfig.designsOrigine à l'inscription ; pour
 * les boutiques plus anciennes, recalculés une fois comme à l'inscription
 * (1er design provisionné en tête) puis enregistrés.
 */
export async function designsOrigine(tenantId: string): Promise<string[]> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { themeConfig: true, description: true, categorie: true },
  });
  if (!tenant) return [];
  const cfg = (tenant.themeConfig as Record<string, any>) || {};
  if (cfg.modeBoutique === "digital") return [DESIGN_DIGITAL];
  if (Array.isArray(cfg.designsOrigine) && cfg.designsOrigine.length) return cfg.designsOrigine;

  const premier = await prisma.theme.findFirst({
    where: { tenantId, slug: { startsWith: PREFIXE_SLUG_DESIGN } },
    orderBy: { createdAt: "asc" },
    select: { slug: true },
  });
  const liste = choisir4Themes(`${tenant.description ?? ""} ${tenant.categorie}`, premier ? fichierDepuisSlugTheme(premier.slug) ?? undefined : undefined, cfg.modeBoutique === "digital");
  await prisma.tenant.update({ where: { id: tenantId }, data: { themeConfig: { ...cfg, designsOrigine: liste } } });
  return liste;
}

/**
 * Un seul Theme AXSO Design par boutique : chaque changement de design en
 * créait un nouveau sans supprimer l'ancien (jusqu'à 6 « actifs » pour une
 * même boutique, doublons dans la page Thèmes). Appeler APRÈS designsOrigine,
 * qui lit le plus ancien pour les boutiques créées avant son enregistrement.
 */
export async function supprimerThemesDesignInactifs(tenantId: string, themeIdActif: string | null) {
  await prisma.theme.deleteMany({
    where: { tenantId, slug: { startsWith: PREFIXE_SLUG_DESIGN }, ...(themeIdActif ? { id: { not: themeIdActif } } : {}) },
  });
}

/** Change le design d'une boutique (page Thèmes, passage des boutiques digitales à KIOSQUE). null : boutique introuvable. */
export async function appliquerDesign(tenantId: string, fichier?: string) {
  // Avant de lire le tenant : peut enregistrer themeConfig.designsOrigine.
  await designsOrigine(tenantId);
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) return null;
  // L'ancienne config (customCss, productPage… du marchand) est fusionnée avec le nouveau design, SANS
  // l'ancien builderTree (voir appliquerNouveauTheme) : il enveloppe l'ancien design et s'afficherait à sa place.
  const ancienConfig = await resolveThemeConfigAsync(tenant.themeId, tenantId, (tenant.themeConfig as any) || {});
  // Ses textes (y compris ceux modifiés dans le Constructeur, dans builderTree) passent au nouveau design.
  const anciens = releverTextes(htmlDuDesign(ancienConfig));
  // Sans fiche, l'adaptation des textes ne tournerait pas : fiche de base d'après ce que le marchand a saisi.
  if (!(await ficheBoutique(tenantId))) await enregistrerFiche(tenantId, null);
  const theme = await provisionerThemeInitial({
    tenantId, categorie: tenant.categorie, slug: tenant.slug, nomBoutique: tenant.nomBoutique,
    devise: tenant.devise, commissionRate: tenant.commissionRate ?? 0.1, fichier, anciens,
  });
  const nouveauBase = await resolveThemeConfigAsync(theme.id, tenantId, {});
  const themeConfig = appliquerNouveauTheme(ancienConfig, nouveauBase);
  await prisma.tenant.update({ where: { id: tenantId }, data: { themeId: theme.id, themeConfig: themeConfig as any } });
  // Un seul Theme de design par boutique — l'ancien n'est plus référencé.
  await supprimerThemesDesignInactifs(tenantId, theme.id);
  return { theme, slug: tenant.slug };
}

/** HTML d'un design tel que le marchand le voit : sections du Constructeur (accueil), sinon le design, puis ses autres pages. */
function htmlDuDesign(cfg: ThemeConfig): string[] {
  const c = cfg as Record<string, any>;
  const sections: string[] = [];
  const parcourir = (nodes: any[]) => nodes?.forEach((n) => { if (n?.type === "embed-html" && typeof n.config?.html === "string") sections.push(n.config.html); parcourir(n?.children); });
  if (Array.isArray(c.builderTree)) parcourir(c.builderTree);
  const pages = ["builderHtmlProduits", "builderHtmlProduit", "builderHtmlPanierChrome", "builderHtmlCheckoutChrome", "builderHtmlConfirmationChrome"];
  return [...(sections.length ? sections : [c.builderHtml]), ...pages.map((k) => c[k])].filter((h): h is string => typeof h === "string" && !!h);
}
