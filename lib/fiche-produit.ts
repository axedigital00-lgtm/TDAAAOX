// Fiche produit — SOURCE UNIQUE des sections et de leurs opérations.
// Le panneau « Fiche produit » du Constructeur ET l'outil Stella
// `modifier_fiche_produit` passent tous les deux par `appliquerActionFiche` :
// toute action faisable à la main l'est par Stella, avec les mêmes garde-fous
// (sections uniques jamais dupliquées, ids uniques, sections de base jamais
// supprimées — seulement masquées). Module pur : client et serveur.
import {
  DEFAULT_PRODUCT_SECTIONS,
  type ProductPageSection,
  type ProductPageSectionStyle,
  type ThemeProductPageConfig,
} from "./theme-config";

export type LayoutFiche = NonNullable<ThemeProductPageConfig["layout"]>;
export const LAYOUTS_FICHE: LayoutFiche[] = ["amazon", "classic", "minimal", "fullwidth"];

type Catalogue = { label: string; base?: true; repetable?: true; defaut: () => Record<string, any> };

// base = présente d'office, jamais supprimée ; repetable = plusieurs exemplaires
// possibles (contenu libre) ; sinon une seule par fiche (éviter les doublons
// qui cassent la mise en page : deux sélecteurs de quantité, deux guides…).
// « Commander via WhatsApp » : désactivé par défaut pour les boutiques créées à partir du 24/10/2026.
// Les boutiques plus anciennes l'avaient affiché par défaut : elles le gardent tant qu'elles ne l'ont
// pas éteint (ancien réglage afficherWhatsApp à false) ou réglé avec la nouvelle option.
export const DEBUT_WHATSAPP_OPTIONNEL = new Date("2026-10-24T00:00:00Z");
export function whatsappFicheActif(cfg: Record<string, unknown>, boutiqueCreeLe?: string | Date | null): boolean {
  if (typeof cfg.commanderWhatsApp === "boolean") return cfg.commanderWhatsApp;
  const ancienne = !!boutiqueCreeLe && new Date(boutiqueCreeLe) < DEBUT_WHATSAPP_OPTIONNEL;
  return ancienne && cfg.afficherWhatsApp !== false;
}

const ligneVide = () => ({ image: "", legende: "", titre: "", texte: "", ctaTexte: "", ctaLien: "" });
const carteVide = () => ({ image: "", titre: "", texte: "", lienTexte: "", lien: "" });

export const SECTIONS_FICHE: Record<string, Catalogue> = {
  gallery:      { label: "Galerie photos", base: true, defaut: () => ({ style: "vertical-thumbs", zoom: true, sticky: true }) },
  info:         { label: "Infos produit", base: true, defaut: () => ({ breadcrumbs: true, badges: true, stock: true }) },
  variants:     { label: "Variantes", base: true, defaut: () => ({ style: "boutons", taille: "md", espacement: "normal", afficherLibelle: true }) },
  quantity:     { label: "Quantité & achat", base: true, defaut: () => ({ afficherQuantite: true, texteBouton: "", couleurBouton: "", couleurTexteBouton: "" }) }, // commanderWhatsApp : bouton « Commander via WhatsApp » — absent = règle de whatsappFicheActif
  trust:        { label: "Badges confiance", base: true, defaut: () => ({ disposition: "grille", colonnes: 3, afficherVendeur: true, items: [{ icone: "🔒", texte: "Paiement sécurisé" }, { icone: "🚚", texte: "Livraison rapide" }] }) },
  // Section de base : diffuse les vidéos rattachées au produit (Produit →
  // Images & vidéos). Aucune URL à saisir ici — le marchand règle le titre et
  // la lecture auto, et la section s'affiche d'elle-même dès qu'un produit a
  // au moins une vidéo. `titre` vide = aucune barre de titre.
  videoProduit: { label: "Vidéo du produit", base: true, defaut: () => ({ titre: "", autoplay: false }) },
  description:  { label: "Description", base: true, defaut: () => ({ ai: true, afficherLivraison: true, livraison: [] }) }, // délais et retours : à remplir par le marchand (onglet masqué tant que vide)
  reviews:      { label: "Avis clients", base: true, defaut: () => ({ titre: "Avis clients", disposition: "grille", afficherResume: true, afficherFormulaire: true, afficherVerifie: true, couleurEtoiles: "", max: 20 }) },
  similar:      { label: "Produits similaires", base: true, defaut: () => ({ count: 4, titre: "Vous aimerez aussi" }) },
  // Sections de contenu (texte enrichi, image avec texte, multiligne, multicolonne, contenu réductible) :
  // valeurs par défaut VIDES — le panneau affiche des exemples en placeholder ; une section jamais remplie
  // ne s'affiche pas sur la vitrine (sectionRemplie). Textes : mise en forme légère (TexteRiche).
  // ctaLien vide = le catalogue de la boutique.
  richtext:     { label: "Texte enrichi", repetable: true, defaut: () => ({ titre: "", texte: "", image: "", alignement: "gauche", ctaTexte: "", ctaLien: "" }) }, // alignement : gauche | centre | droite
  imageTexte:   { label: "Image avec texte", repetable: true, defaut: () => ({ image: "", titre: "", texte: "", ctaTexte: "", ctaLien: "", hauteur: "adapter", largeur: "moyen", position: "gauche" }) }, // hauteur : adapter | petit | moyen | grand ; largeur (ordinateur) : petit | moyen | grand ; position de l'image : gauche | droite
  multiligne:   { label: "Multiligne", repetable: true, defaut: () => ({ titre: "", zigzag: true, hauteurImage: "adapter", items: [ligneVide(), ligneVide()] }) }, // items : { image, titre, texte, ctaTexte, ctaLien }
  multicolonne: { label: "Multicolonne", repetable: true, defaut: () => ({ titre: "", colonnes: 3, colonnesMobile: 1, carrousel: false, alignement: "gauche", largeurImage: "pleine", rapportImage: "adapte", items: [carteVide(), carteVide(), carteVide()] }) }, // colonnes 2-4, colonnesMobile 1-2 ; largeurImage tiers|moitie|pleine ; rapportImage adapte|paysage|portrait|carre|cercle ; items : { image, titre, texte, lienTexte, lien }
  reductible:   { label: "Contenu réductible", repetable: true, defaut: () => ({ titre: "", premiereOuverte: true, items: [{ titre: "", contenu: "", image: "" }, { titre: "", contenu: "", image: "" }] }) }, // accordéon : items { titre, contenu, image }
  // Sections ci-dessous : plus de faux contenu par défaut (« Avantage 1 », « Étape 1 », « Répondez ici. »…) :
  // éléments vides, exemples en placeholder dans le panneau ; les anciens textes d'exemple encore
  // enregistrés sont ignorés à l'affichage (plein / EXEMPLES).
  features:     { label: "Points forts", repetable: true, defaut: () => ({ titre: "Pourquoi choisir ce produit ?", items: [{ icone: "✓", titre: "", texte: "" }, { icone: "⚡", titre: "", texte: "" }, { icone: "♻️", titre: "", texte: "" }] }) },
  howto:        { label: "Mode d'emploi", defaut: () => ({ titre: "Comment l'utiliser ?", style: "etapes", steps: ["01", "02", "03"].map((num) => ({ num, titre: "", texte: "", image: "" })) }) }, // style : etapes | accordeon | carrousel | colonnes
  banner:       { label: "Bannière image", repetable: true, defaut: () => ({ titre: "", texte: "", imageUrl: "", ctaTexte: "" }) },
  video:        { label: "Vidéo", repetable: true, defaut: () => ({ titre: "", videoUrl: "", autoplay: false }) },
  faq:          { label: "FAQ produit", defaut: () => ({ titre: "Questions fréquentes", items: [{ question: "", reponse: "" }] }) },
  specs:        { label: "Caractéristiques", defaut: () => ({ titre: "Caractéristiques techniques", rows: [{ cle: "Matière", valeur: "" }, { cle: "Dimensions", valeur: "" }, { cle: "Poids", valeur: "" }] }) }, // lignes sans valeur : masquées
  ingredients:  { label: "Ingrédients / Matières", defaut: () => ({ titre: "Composition", texte: "", items: [{ image: "", nom: "", desc: "" }, { image: "", nom: "", desc: "" }] }) }, // chaque élément : image et/ou texte
  testimonials: { label: "Témoignages", defaut: () => ({ titre: "Ils en parlent", items: [{ nom: "", note: 5, texte: "", avatar: "", photo: "" }] }) }, // vrais avis à recopier par le marchand (texte et/ou capture « photo ») ; vides = masqués
  sizeguide:    { label: "Guide des tailles", defaut: () => ({ titre: "Guide des tailles", headers: ["Taille", "Tour de poitrine", "Tour de taille", "Tour de hanches"], rows: [{ cells: ["XS", "80-84 cm", "60-64 cm", "86-90 cm"] }, { cells: ["S", "84-88 cm", "64-68 cm", "90-94 cm"] }, { cells: ["M", "88-92 cm", "68-72 cm", "94-98 cm"] }] }) },
  guarantee:    { label: "Garantie & SAV", defaut: () => ({ titre: "Notre garantie", items: [{ icone: "🛡️", titre: "", texte: "" }, { icone: "🔄", titre: "", texte: "" }, { icone: "📞", titre: "", texte: "" }] }) }, // conditions réelles à remplir ; vides = masquées
  bundle:       { label: "Pack / Bundle", defaut: () => ({ titre: "Souvent achetés ensemble", items: [{ nom: "", imageUrl: "", prix: "" }, { nom: "", imageUrl: "", prix: "" }], ctaTexte: "Voir les produits" }) }, // pas de panier : le bouton mène au catalogue
  comparison:   { label: "Tableau comparatif", defaut: () => ({ titre: "Comparaison", headers: ["Caractéristique", "Ce produit", "Standard"], rows: [{ cells: ["", "", ""] }, { cells: ["", "", ""] }], images: ["", "", ""] }) }, // images : une par colonne, facultative
  countdown:    { label: "Compte à rebours", defaut: () => ({ titre: "Offre limitée", texte: "Ne manquez pas cette opportunité !", dateFin: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16), ctaTexte: "Profiter maintenant" }) },
  social:       { label: "Partage social", defaut: () => ({}) },
};

export const TYPES_FICHE = Object.keys(SECTIONS_FICHE);

// ─── A11 / règle E : section non remplie ─────────────────────────────────────
// Textes d'exemple des anciennes valeurs par défaut (fiches enregistrées avant le
// 09/12/2026, et anciens « + Ajouter » du panneau) : comptés comme vides.
const EXEMPLES = new Set(["Votre texte ici.", "Description", "Description de l'étape ici.", "Répondez ici.", "Réponse ici.", "Question ?", "Offre spéciale", "Titre", "Nouvelle étape", "Produit"]);
const EXEMPLE_NUMEROTE = /^(Avantage|Étape|Ingrédient|Caractéristique|Produit complémentaire) \d$/;
/** Texte réellement saisi : ni vide, ni texte d'exemple. */
export const plein = (v: unknown): v is string => typeof v === "string" && !!v.trim() && !EXEMPLES.has(v.trim()) && !EXEMPLE_NUMEROTE.test(v.trim());
/** Ligne de multiligne / carte de multicolonne : une image, un titre ou un texte suffit. */
export const elementRempli = (it: any) => plein(it?.image) || plein(it?.titre) || plein(it?.texte);
/** Rangée de contenu réductible : un titre, et un contenu ou une image. */
export const rangeeRemplie = (it: any) => plein(it?.titre) && (plein(it?.contenu) || plein(it?.image));

// Liste d'éléments de chaque type de section, et ce qui rend un élément « rempli ».
const ELEMENTS: Record<string, [cle: string, rempli: (it: any) => boolean]> = {
  multiligne: ["items", elementRempli],
  multicolonne: ["items", elementRempli],
  reductible: ["items", rangeeRemplie],
  features: ["items", (it) => plein(it?.titre) || plein(it?.texte)],
  guarantee: ["items", (it) => plein(it?.titre) || plein(it?.texte)],
  howto: ["steps", (it) => plein(it?.titre) || plein(it?.texte) || plein(it?.image)],
  faq: ["items", (it) => plein(it?.question) && plein(it?.reponse)],
  testimonials: ["items", (it) => plein(it?.texte) || plein(it?.photo)],
  ingredients: ["items", (it) => plein(it?.image) || plein(it?.nom) || plein(it?.desc)],
  bundle: ["items", (it) => plein(it?.nom) || plein(it?.imageUrl)],
  specs: ["rows", (it) => plein(it?.valeur)],
  comparison: ["rows", (it) => (it?.cells ?? []).slice(1).some(plein)],
};

/** Éléments réellement remplis d'une section (ceux affichés sur la vitrine). */
export function elementsRemplis(type: string, config?: Record<string, any>): any[] {
  const e = ELEMENTS[type];
  const liste = e && config?.[e[0]];
  return Array.isArray(liste) ? liste.filter(e[1]) : [];
}

/**
 * Une section ajoutée mais jamais remplie ne s'affiche pas sur la vitrine
 * (pas de « Votre texte ici » ni « Avantage 1 » publiés). Le panneau la signale
 * « à remplir ». Un titre seul ne suffit pas (choix assumé). Autres types
 * (sections de base, vidéo, guide des tailles…) : toujours « remplies ».
 */
export function sectionRemplie(s: { type: string; config?: Record<string, any> }): boolean {
  const c = s.config ?? {};
  switch (s.type) {
    case "richtext": return plein(c.texte) || plein(c.image);
    case "imageTexte": return plein(c.image) || plein(c.texte);
    case "banner": return plein(c.imageUrl) || plein(c.titre) || plein(c.texte);
    case "ingredients": return plein(c.texte) || elementsRemplis(s.type, c).length > 0;
    default: return ELEMENTS[s.type] ? elementsRemplis(s.type, c).length > 0 : true;
  }
}

// ─── D1 : « Quantité & achat » masquable ? ───────────────────────────────────
/**
 * Données hors config utiles aux règles : `autreMoyenCommande` = un autre bouton
 * pour commander est présent sur la fiche (Releasit COD / Commande express
 * active AVEC son bouton fixe). Absent = non : prudence.
 */
export type ContexteFiche = { autreMoyenCommande?: boolean };
/** Releasit COD (Commande express) offre son propre bouton de commande sur la fiche : active et bouton fixe affiché. */
export const commandeExpressSurFiche = (r?: { actif?: boolean; boutonCollant?: boolean } | null) => !!r?.actif && r.boutonCollant !== false;

const STYLE_CLES: (keyof ProductPageSectionStyle)[] = ["bgColor", "textColor", "paddingY", "marginY", "maxWidth", "align", "fontScale"];

/** Fiche effective d'un produit : sa fiche personnalisée, sinon le template global. */
export function ficheDuProduit(cfg: { productPage?: ThemeProductPageConfig; productPagesParProduit?: Record<string, ThemeProductPageConfig> } | null | undefined, produitId?: string | null): ThemeProductPageConfig | undefined {
  return (produitId && cfg?.productPagesParProduit?.[produitId]) || cfg?.productPage;
}

export function sectionsFiche(pp?: ThemeProductPageConfig | null): ProductPageSection[] {
  return avecVideoProduit(pp?.sections?.length ? pp.sections : DEFAULT_PRODUCT_SECTIONS.map((s) => ({ ...s, config: { ...s.config } })))
    .filter((s) => s.type !== "addToCart"); // ancien bloc : il n'y a plus de panier
}

/**
 * Garantit la présence de la section « Vidéo du produit » juste avant la
 * description, y compris pour les fiches enregistrées AVANT son introduction
 * (toutes les boutiques existantes, dont `sections` ne la contient donc pas).
 *
 * Elle est ajoutée une seule fois puis fait partie de la config : si le
 * marchand la masque (actif: false) ou la déplace, elle n'est jamais réinsérée
 * ni repositionnée, puisque le test porte sur sa présence et non sur son état.
 */
function avecVideoProduit(sections: ProductPageSection[]): ProductPageSection[] {
  if (sections.some((s) => s.type === "videoProduit")) return sections;
  const i = sections.findIndex((s) => s.type === "description");
  const video: ProductPageSection = { id: "videoProduit", type: "videoProduit", actif: true, config: { ...SECTIONS_FICHE.videoProduit.defaut() } };
  const next = [...sections];
  next.splice(i >= 0 ? i : next.length, 0, video);
  return next;
}

/** Types déjà présents qui ne peuvent plus être ajoutés (sections uniques). */
export function typesIndisponibles(sections: ProductPageSection[]): Set<string> {
  return new Set(sections.filter((s) => !SECTIONS_FICHE[s.type]?.repetable).map((s) => s.type));
}

function nouvelId(type: string, sections: ProductPageSection[]): string {
  const ids = new Set(sections.map((s) => s.id));
  let id: string;
  do id = `${type}-${Math.random().toString(36).slice(2, 10)}`; while (ids.has(id));
  return id;
}

/** Retrouve une section par id, ou par type pour une section unique (pratique pour Stella). */
export function trouverSection(sections: ProductPageSection[], ref: string): ProductPageSection | undefined {
  return sections.find((s) => s.id === ref) ?? sections.find((s) => s.type === ref);
}

export type ActionFiche =
  | { action: "ajouter"; type: string; index?: number; config?: Record<string, any> }
  | { action: "supprimer"; section: string }
  | { action: "deplacer"; section: string; index: number }
  | { action: "afficher" | "masquer"; section: string }
  | { action: "configurer"; section: string; config: Record<string, any> }
  | { action: "styliser"; section: string; style: Record<string, any> }
  | { action: "mise_en_page"; layout: string }
  | { action: "page_longue"; contenus?: Record<string, Record<string, any>>; famille?: FamilleFiche };

// ─── C6 : modèle de page longue ──────────────────────────────────────────────
/**
 * Blocs composés par « page_longue », dans l'ordre de la page de référence
 * (cahier du 09/12/2026, partie B), insérés juste après la description.
 * Les textes viennent de `contenus` (rédigés par Stella à partir de la
 * description et des photos du marchand) ; un bloc sans contenu reste vide,
 * donc invisible sur la vitrine et marqué « à remplir » : rien n'est inventé.
 */
export type FamilleFiche = "beaute_sante" | "mode" | "electronique" | "alimentation" | "numerique" | "autre";
export const FAMILLES_FICHE: FamilleFiche[] = ["beaute_sante", "mode", "electronique", "alimentation", "numerique", "autre"];
type BlocModele = { cle: string; type: string; titre: string; config?: Record<string, any>; familles?: FamilleFiche[] };
const PHYSIQUES: FamilleFiche[] = ["beaute_sante", "mode", "electronique", "alimentation", "autre"];
export const MODELE_PAGE_LONGUE: BlocModele[] = [
  { cle: "pointsForts", type: "features",     titre: "Pourquoi vous allez l'adorer" },
  { cle: "probleme",    type: "multicolonne", titre: "Le problème", familles: ["beaute_sante", "mode", "electronique", "alimentation", "autre"] },
  { cle: "cible",       type: "multicolonne", titre: "Pour qui ?", config: { colonnes: 4, colonnesMobile: 2 }, familles: ["beaute_sante", "mode", "alimentation", "numerique", "autre"] },
  { cle: "apprendre",   type: "multicolonne", titre: "Ce que vous allez apprendre", familles: ["numerique"] },
  { cle: "mecanisme",   type: "imageTexte",   titre: "Comment ça marche", config: { boutonCommander: true } },
  { cle: "chronologie", type: "multiligne",   titre: "Les résultats, étape par étape", config: { boutonCommander: true }, familles: ["beaute_sante"] },
  { cle: "formule",     type: "imageTexte",   titre: "La composition", config: { position: "droite" }, familles: ["beaute_sante", "alimentation"] },
  { cle: "matiere",     type: "imageTexte",   titre: "Matière et entretien", config: { position: "droite" }, familles: ["mode"] },
  { cle: "caracteristiques", type: "specs",   titre: "Caractéristiques", config: { rows: [] }, familles: ["electronique", "autre"] },
  { cle: "programme",   type: "reductible",   titre: "Contenu du programme", familles: ["numerique"] },
  { cle: "modeEmploi",  type: "howto",        titre: "Comment l'utiliser ?", familles: PHYSIQUES },
  { cle: "comparatif",  type: "comparison",   titre: "Pourquoi le choisir ?" },
  { cle: "guideTailles", type: "sizeguide",   titre: "Guide des tailles", familles: ["mode"] },
  { cle: "garantie",    type: "guarantee",    titre: "Nos engagements" },
  { cle: "faq",         type: "faq",          titre: "Questions fréquentes" },
  // Rappel final, placé juste avant « Produits similaires » (fin de page).
  { cle: "rappel",      type: "richtext",     titre: "Prêt à commander ?", config: { alignement: "centre", boutonCommander: true } },
];
/** Blocs d'une famille de produits ; sans famille : tous sauf ceux réservés à une seule famille. */
export const blocsDeLaFamille = (famille?: FamilleFiche) =>
  MODELE_PAGE_LONGUE.filter((b) => (famille ? !b.familles || b.familles.includes(famille) : !b.familles || b.familles.length > 1));

function pageLongue(sections: ProductPageSection[], contenus: Record<string, Record<string, any>> = {}, famille?: FamilleFiche): ProductPageSection[] {
  if (famille && !FAMILLES_FICHE.includes(famille)) throw new Error(`Famille inconnue : « ${famille} » (${FAMILLES_FICHE.join(", ")}).`);
  const modele = blocsDeLaFamille(famille);
  const inconnues = Object.keys(contenus).filter((k) => !modele.some((b) => b.cle === k));
  if (inconnues.length) throw new Error(`Bloc(s) inconnu(s) : ${inconnues.join(", ")}. Blocs possibles : ${modele.map((b) => b.cle).join(", ")}.`);
  // Bloc déjà composé (marqué `modele`) ou section unique déjà présente : mise à jour et replacée, jamais doublée.
  const existant = (b: BlocModele) =>
    sections.find((s) => s.config?.modele === b.cle) ?? (SECTIONS_FICHE[b.type].repetable ? undefined : sections.find((s) => s.type === b.type));
  const blocs: ProductPageSection[] = modele.map((b) => {
    const e = existant(b);
    const config: Record<string, any> = { ...SECTIONS_FICHE[b.type].defaut(), ...b.config, ...e?.config, ...contenus[b.cle], modele: b.cle };
    if (!plein(config.titre)) config.titre = b.titre;
    // Bloc qui reçoit du contenu : affiché (une ancienne fiche avait pu le masquer quand il était vide).
    return { id: e?.id ?? nouvelId(b.type, sections), type: b.type as any, actif: contenus[b.cle] ? true : e?.actif ?? true, config, ...(e?.style && { style: e.style }) };
  });
  const ids = new Set(blocs.map((b) => b.id));
  // Blocs d'une composition précédente qui n'appartiennent plus au modèle (autre famille) : retirés.
  const reste = sections.filter((s) => !ids.has(s.id) && !(s.config?.modele && !modele.some((b) => b.cle === s.config!.modele)));
  const rappel = blocs.filter((b) => b.config.modele === "rappel");
  const corps = blocs.filter((b) => b.config.modele !== "rappel");
  const i = reste.findIndex((s) => s.type === "description");
  reste.splice(i >= 0 ? i + 1 : reste.length, 0, ...corps);
  const fin = reste.findIndex((s) => s.type === "similar");
  reste.splice(fin >= 0 ? fin : reste.length, 0, ...rappel);
  return reste;
}

/**
 * Applique une action à la fiche produit et renvoie la nouvelle config.
 * Lève une Error au message lisible (affiché au marchand / renvoyé à Stella)
 * si l'action est invalide — jamais d'état cassé enregistré.
 */
export function appliquerActionFiche(pp: ThemeProductPageConfig | null | undefined, a: ActionFiche, ctx: ContexteFiche = {}): { pp: ThemeProductPageConfig; id?: string } {
  const base: ThemeProductPageConfig = { ...(pp ?? {}) };
  const sections = sectionsFiche(pp);
  const cible = "section" in a ? trouverSection(sections, a.section) : undefined;
  if ("section" in a && !cible) throw new Error(`Section « ${a.section} » introuvable sur la fiche produit.`);
  const clamp = (i: number, max: number) => Math.max(0, Math.min(max, Math.round(i)));

  switch (a.action) {
    case "ajouter": {
      const cat = SECTIONS_FICHE[a.type];
      if (!cat) throw new Error(`Type de section inconnu : « ${a.type} ».`);
      if (typesIndisponibles(sections).has(a.type)) throw new Error(`La section « ${cat.label} » est déjà sur la fiche (une seule autorisée).`);
      const id = nouvelId(a.type, sections);
      const next = [...sections];
      next.splice(clamp(a.index ?? next.length, next.length), 0, { id, type: a.type as any, actif: true, config: { ...cat.defaut(), ...(a.config ?? {}) } });
      return { pp: { ...base, sections: next }, id };
    }
    case "supprimer": {
      if (SECTIONS_FICHE[cible!.type]?.base) throw new Error(`« ${SECTIONS_FICHE[cible!.type].label} » est une section de base : elle peut être masquée, pas supprimée.`);
      return { pp: { ...base, sections: sections.filter((s) => s.id !== cible!.id) } };
    }
    case "deplacer": {
      const next = sections.filter((s) => s.id !== cible!.id);
      next.splice(clamp(a.index, next.length), 0, cible!);
      return { pp: { ...base, sections: next } };
    }
    case "afficher":
    case "masquer":
      // D1 : le bouton Commander/Acheter vit dans « Quantité & achat » : masquable seulement si un autre moyen de
      // commander est actif sur la fiche (sinon on masque la quantité ou WhatsApp dans ses réglages). La vitrine la
      // réaffiche d'elle-même si ce moyen disparaît ensuite (Commande express coupée, produit numérique).
      // « Variantes » se masque : plus de sélecteur, la commande part sans variante, au prix et sur le stock du produit.
      if (a.action === "masquer" && cible!.type === "quantity" && !ctx.autreMoyenCommande)
        throw new Error(`« ${SECTIONS_FICHE.quantity.label} » contient le bouton pour commander : elle ne peut être masquée que si la Commande express (Releasit COD) est active avec son bouton fixe. Sinon, plus personne ne pourrait commander.`);
      return { pp: { ...base, sections: sections.map((s) => (s.id === cible!.id ? { ...s, actif: a.action === "afficher" } : s)) } };
    case "configurer":
      return { pp: { ...base, sections: sections.map((s) => (s.id === cible!.id ? { ...s, config: { ...s.config, ...a.config } } : s)) } };
    case "styliser": {
      const style = Object.fromEntries(Object.entries(a.style ?? {}).filter(([k]) => (STYLE_CLES as string[]).includes(k)));
      if (!Object.keys(style).length) throw new Error(`Aucun style reconnu. Propriétés possibles : ${STYLE_CLES.join(", ")}.`);
      return { pp: { ...base, sections: sections.map((s) => (s.id === cible!.id ? { ...s, style: { ...s.style, ...style } } : s)) } };
    }
    case "mise_en_page": {
      if (!(LAYOUTS_FICHE as string[]).includes(a.layout)) throw new Error(`Mise en page inconnue : « ${a.layout} » (${LAYOUTS_FICHE.join(", ")}).`);
      return { pp: { ...base, sections, layout: a.layout as LayoutFiche } };
    }
    case "page_longue":
      return { pp: { ...base, sections: pageLongue(sections, a.contenus, a.famille) } };
    default:
      throw new Error(`Action inconnue : « ${(a as { action?: string }).action} ».`);
  }
}

/** Résumé lisible de la fiche (ordre, état, id) — pour Stella. */
export function resumerFiche(pp?: ThemeProductPageConfig | null): string {
  const s = sectionsFiche(pp);
  return `Mise en page : ${pp?.layout ?? "amazon"}\n` + s.map((x, i) => `${i}. ${SECTIONS_FICHE[x.type]?.label ?? x.type} [id=${x.id}, type=${x.type}]${x.actif ? "" : " (masquée)"}${sectionRemplie(x) ? "" : " (vide : non affichée, à remplir)"}`).join("\n");
}
