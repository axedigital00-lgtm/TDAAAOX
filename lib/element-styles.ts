// Styles par ÉLÉMENT (un titre, un bouton, une image… d'un design ou de la
// vitrine digitale), édités depuis le panneau de droite des Constructeurs.
// Source unique : `ElementStyles` (JSON dans la config de la boutique) →
// `cssElements()` → le MÊME CSS dans l'aperçu et sur la boutique en ligne.
// Ciblage par attribut `data-axs-el` ; `!important` pour passer devant le CSS
// du design. Tablette/mobile en container queries : ils suivent la largeur de
// l'aperçu comme celle de l'écran réel (le conteneur fait toute la page).
import { fontEntry } from "./theme-fonts";

export type EtatStyle = "base" | "hover" | "tablet" | "mobile";

export interface ElementStyle {
  police?: string; // id de lib/theme-fonts.ts (FONTS[].v)
  taille?: string;
  graisse?: string;
  interligne?: string;
  espacementLettres?: string;
  casse?: "none" | "uppercase" | "lowercase" | "capitalize";
  alignement?: "left" | "center" | "right" | "justify";
  couleur?: string;
  fond?: string;
  degrade?: string;
  imageFond?: string; // image de fond (couvre l'élément), par-dessus couleur et dégradé
  bordureEpaisseur?: string;
  bordureCouleur?: string;
  rayon?: string;
  ombre?: NiveauOmbre; // ombre portée (box-shadow) ; « aucune » retire celle du design
  ombreCouleur?: string; // vide = noir
  paddingHaut?: string; paddingDroite?: string; paddingBas?: string; paddingGauche?: string;
  margeHaut?: string; margeDroite?: string; margeBas?: string; margeGauche?: string;
  largeur?: string;
  largeurMax?: string;
  hauteur?: string;
  masque?: boolean;
}

// Ombre portée : 3 intensités + « aucune » ; la couleur choisie garde l'opacité du niveau.
export type NiveauOmbre = "aucune" | "legere" | "moyenne" | "forte";
export const NIVEAUX_OMBRE = [["aucune", "Aucune"], ["legere", "Légère"], ["moyenne", "Moyenne"], ["forte", "Forte"]] as const; // choix des panneaux
const OMBRES: Record<Exclude<NiveauOmbre, "aucune">, [string, number]> = {
  legere: ["0 1px 3px", 12], moyenne: ["0 6px 16px", 16], forte: ["0 16px 40px", 24],
};
/** Valeur CSS box-shadow d'un niveau (undefined = niveau inconnu ou absent : rien n'est écrit). */
export function ombreCss(niveau?: string, couleur?: string): string | undefined {
  if (niveau === "aucune") return "none";
  const o = OMBRES[niveau as keyof typeof OMBRES];
  if (!o) return undefined;
  return `${o[0]} ${couleur ? `color-mix(in srgb, ${couleur} ${o[1] * 2}%, transparent)` : `rgba(0,0,0,${o[1] / 100})`}`;
}

export type ElementStyles = Record<string, Partial<Record<EtatStyle, ElementStyle>>>;

export const BREAKPOINT_TABLETTE = 1023; // mêmes seuils que components/storefront/blocks/styleUtils.ts
export const BREAKPOINT_MOBILE = 639;

function declarations(s: ElementStyle): string {
  const d: [string, string | undefined][] = [
    ["font-family", s.police ? `'${fontEntry(s.police)?.label ?? s.police}', sans-serif` : undefined],
    ["font-size", s.taille],
    ["font-weight", s.graisse],
    ["line-height", s.interligne],
    ["letter-spacing", s.espacementLettres],
    ["text-transform", s.casse],
    ["text-align", s.alignement],
    ["color", s.couleur],
    ["background", s.degrade || undefined],
    ["background-color", s.degrade ? undefined : s.fond],
    ["background-image", s.imageFond ? `url("${s.imageFond.replace(/"/g, "%22")}")` : undefined],
    ["background-size", s.imageFond ? "cover" : undefined],
    ["background-position", s.imageFond ? "center" : undefined],
    ["background-repeat", s.imageFond ? "no-repeat" : undefined],
    ["border-width", s.bordureEpaisseur],
    ["border-style", s.bordureEpaisseur ? "solid" : undefined],
    ["border-color", s.bordureCouleur],
    ["border-radius", s.rayon],
    ["box-shadow", ombreCss(s.ombre, s.ombreCouleur)],
    ["padding-top", s.paddingHaut], ["padding-right", s.paddingDroite], ["padding-bottom", s.paddingBas], ["padding-left", s.paddingGauche],
    ["margin-top", s.margeHaut], ["margin-right", s.margeDroite], ["margin-bottom", s.margeBas], ["margin-left", s.margeGauche],
    ["width", s.largeur],
    ["max-width", s.largeurMax],
    ["height", s.hauteur],
    ["display", s.masque ? "none" : undefined],
  ];
  return d.filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k}:${v} !important;`).join("");
}

/**
 * CSS de tous les éléments stylés. `racine` : conteneur où chercher (défaut : toute la page).
 * `parSelecteur` : les clés sont des sélecteurs CSS (pages catalogue, commande… — lib/elements-pages.ts) ;
 * tablette/mobile y sont aussi en @media, ces pages n'ayant pas toujours de conteneur de référence.
 */
export function cssElements(styles?: ElementStyles, racine = "", avecImports = true, parSelecteur = false): string {
  if (!styles) return "";
  const regles: string[] = [];
  for (const [id, etats] of Object.entries(styles)) {
    const sel = parSelecteur ? id.replace(/[{}<]/g, "") : `${racine ? racine + " " : ""}[data-axs-el="${id.replace(/"/g, "")}"]`;
    const bloc = (etat: EtatStyle, selecteur = sel) => {
      const decl = etats[etat] && declarations(etats[etat]!);
      return decl ? `${selecteur}{${decl}}` : "";
    };
    regles.push(bloc("base"), bloc("hover", `${sel}:hover`), margeFond(etats.base, sel));
    for (const [etat, max] of [["tablet", BREAKPOINT_TABLETTE], ["mobile", BREAKPOINT_MOBILE]] as const) {
      const b = bloc(etat);
      if (!b) continue;
      regles.push(`@container (max-width:${max}px){${b}}`);
      if (parSelecteur) regles.push(`@media (max-width:${max}px){${b}}`);
    }
  }
  return (avecImports ? importPolices(policesDe(styles)) : "") + regles.filter(Boolean).join("");
}

// Bloc avec un arrière-plan (fond, dégradé, image) sans marge intérieure réglée : son contenu
// collait aux bords. Marge par défaut, comme Shopify : ~16 px sur mobile, jusqu'à 40 px sur PC
// (cqw = largeur de la page, juste aussi dans l'aperçu). Boutons, liens, textes et images : inchangés.
const SANS_MARGE_AUTO = "a,button,img,input,select,textarea,span,label,svg,video,h1,h2,h3,h4,h5,h6,p,li";
function margeFond(s: ElementStyle | undefined, sel: string) {
  if (!s || !(s.fond || s.degrade || s.imageFond)) return "";
  const auto = "clamp(16px,4cqw,40px)";
  const marge = s.paddingHaut || s.paddingDroite || s.paddingBas || s.paddingGauche ? ""
    : `${sel}:not(${SANS_MARGE_AUTO}){padding:${auto} !important;box-sizing:border-box !important}`;
  return marge + pleineLargeur(s, sel, marge ? auto : "0px");
}

// Bloc de page (data-axs-bloc, ex. section sous la fiche produit) avec un arrière-plan : le FOND va
// d'un bord à l'autre de l'écran, comme Shopify — marges négatives jusqu'aux bords du conteneur
// @container (100cqw, sans barre de défilement, juste aussi dans l'aperçu) ; le CONTENU ne bouge pas
// (la marge intérieure s'augmente d'autant). Largeur ou marges réglées par le marchand : respectées.
function pleineLargeur(s: ElementStyle, sel: string, defaut: string) {
  if (s.largeur || s.largeurMax || s.margeGauche || s.margeDroite) return "";
  const deborde = "calc(50cqw - 50%)";
  return `${sel}[data-axs-bloc]{margin-left:calc(50% - 50cqw) !important;margin-right:calc(50% - 50cqw) !important;`
    + `padding-left:calc(${deborde} + ${s.paddingGauche || defaut}) !important;padding-right:calc(${deborde} + ${s.paddingDroite || defaut}) !important;box-sizing:border-box !important}`;
}

export function policesDe(styles?: ElementStyles): string[] {
  const ids = new Set<string>();
  for (const etats of Object.values(styles ?? {})) for (const s of Object.values(etats)) if (s?.police) ids.add(s.police);
  return [...ids];
}

/** `@import` Google Fonts pour les polices choisies (à placer en tête d'une feuille). */
export function importPolices(ids: string[]): string {
  const familles = [...new Set(ids.map((v) => fontEntry(v)?.gf).filter(Boolean))];
  return familles.length ? `@import url('https://fonts.googleapis.com/css2?${familles.map((f) => `family=${f}`).join("&")}&display=swap');` : "";
}

/** Met à jour un état d'un élément ; une valeur vide retire la propriété (retour au style du design). */
export function majStyleElement(styles: ElementStyles | undefined, id: string, etat: EtatStyle, patch: Partial<ElementStyle>): ElementStyles {
  const actuel = { ...(styles?.[id]?.[etat] ?? {}), ...patch } as Record<string, unknown>;
  for (const k of Object.keys(actuel)) if (actuel[k] === "" || actuel[k] === undefined || actuel[k] === false) delete actuel[k];
  const etats = { ...(styles?.[id] ?? {}), [etat]: actuel };
  if (!Object.keys(actuel).length) delete etats[etat];
  const suivant = { ...(styles ?? {}), [id]: etats };
  if (!Object.keys(etats).length) delete suivant[id];
  return suivant;
}

// Auto-vérification : `ELEMENT_STYLES_CHECK=1 npx tsx lib/element-styles.ts`
if (process.env.ELEMENT_STYLES_CHECK) {
  let s = majStyleElement(undefined, "t1", "base", { couleur: "#f00", police: "inter", taille: "20px" });
  s = majStyleElement(s, "t1", "hover", { couleur: "#00f" });
  s = majStyleElement(s, "t1", "mobile", { taille: "14px", masque: true });
  const css = cssElements(s);
  console.assert(css.startsWith("@import url('https://fonts.googleapis.com/css2?family=Inter"), "police chargée");
  console.assert(css.includes(`[data-axs-el="t1"]{font-family:'Inter', sans-serif !important;font-size:20px !important;color:#f00 !important;}`), "base");
  console.assert(css.includes(`[data-axs-el="t1"]:hover{color:#00f !important;}`), "survol");
  console.assert(css.includes(`@container (max-width:639px){[data-axs-el="t1"]{font-size:14px !important;display:none !important;}}`), "mobile");
  console.assert(cssElements(majStyleElement(s, "t2", "base", { ombre: "moyenne" })).includes(`[data-axs-el="t2"]{box-shadow:0 6px 16px rgba(0,0,0,0.16) !important;}`), "ombre");
  console.assert(ombreCss("aucune") === "none" && ombreCss("x") === undefined, "ombre aucune / inconnue");
  s = majStyleElement(s, "t1", "hover", { couleur: "" });
  console.assert(!cssElements(s).includes(":hover"), "valeur vide = propriété retirée");
  console.log(css);
}
