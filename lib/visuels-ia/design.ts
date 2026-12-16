// Emplacements d'images des designs (Templates/*.html) : repérage commun à tous, sans cas particulier
// par fichier. Chaque image d'exemple est remplacée par une adresse stable de la boutique
// (/api/visuels-ia/<boutique>/<emplacement>) : un fond aux couleurs du design pendant la génération, puis
// l'image IA — ou l'image de base du design si les modèles ne répondent plus (règle du fondateur,
// 30/11/2026). Son identifiant Unsplash voyage dans l'adresse (« ~<id> »). Une image changée par le marchand n'a plus cette adresse : elle n'est jamais écrasée.
// Serveur uniquement (node-html-parser). Testé sur tous les designs dans tests/visuels-ia.test.ts.
import { parse, type HTMLElement } from "node-html-parser";
import { NB_GALERIE, PRODUITS_MAX, type Fiche } from "./regles";
import { echapperHtml as echapper } from "@/lib/utils";

export interface ContexteDesign { tenantId: string; couleurs: { fond?: string; accent?: string; texte?: string; surface?: string }; univers?: string[] }

const hex = (c?: string) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c!.slice(1).toLowerCase() : "");
export const PREFIXE = "/api/visuels-ia/";
export const adresseVisuel = (c: ContexteDesign, cle: string, base = "") =>
  `${PREFIXE}${c.tenantId}/${cle}?c=${hex(c.couleurs.accent) || "8a8a8a"}-${hex(c.couleurs.surface) || hex(c.couleurs.fond) || "eeeeee"}${base ? `~${base}` : ""}`;
export const RE_ADRESSE = /\/api\/visuels-ia\/([a-z0-9]+)\/([a-z]+(?:-\d+)?)(?:\?c=([0-9a-f-]*)(?:~([a-z0-9-]+))?)?/g;
const idBase = (src = "") => src.match(/images\.unsplash\.com\/photo-([a-z0-9-]+)/i)?.[1] ?? "";
export const imageDeBase = (id: string) => (/^[a-z0-9-]{8,60}$/i.test(id) ? `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1400&q=80` : null);

const estExemple = (img: HTMLElement) => /^https?:\/\//i.test(img.getAttribute("src") ?? "");
const dansGrille = (el: HTMLElement) => !!el.closest("#homeGrid, #plpGrid");
const VIDE = '<p style="grid-column:1/-1;text-align:center;padding:32px 16px;opacity:.7">Les produits arrivent bientôt.</p>';

/** Plus petit bloc répété (tuile) qui contient cette image et aucune autre image de la section. */
function tuileDe(img: HTMLElement, section: HTMLElement): HTMLElement {
  let el = img;
  while (el.parentNode && el.parentNode !== section && (el.parentNode as HTMLElement).querySelectorAll("img").length === 1) el = el.parentNode as HTMLElement;
  return el;
}
const libelleDe = (tuile: HTMLElement) => tuile.querySelector("h2,h3,h4,b,strong,figcaption");

function poser(img: HTMLElement, c: ContexteDesign, cle: string) {
  img.setAttribute("src", adresseVisuel(c, cle, idBase(img.getAttribute("src"))));
  img.setAttribute("alt", "");
  img.removeAttribute("srcset");
}

/** Sections de premier niveau d'une page ou d'une vue. */
function sections(racine: HTMLElement): HTMLElement[] {
  const s = racine.querySelectorAll("section, header, footer").filter((x) => !(x.parentNode as HTMLElement)?.closest?.("section, header, footer"));
  return s.length ? s : [racine];
}

/**
 * Remplace toutes les images d'exemple d'un morceau de design. Rôles d'après la structure :
 * section du titre principal → bannière ; première série d'images légendées → univers de la boutique ;
 * image seule → à-propos ; le reste → galerie, puis photos de ses produits.
 */
export function poserVisuels(html: string, c: ContexteDesign): string {
  const racine = parse(html);
  racine.querySelectorAll("#homeGrid, #plpGrid").forEach((g) => {
    if (g.querySelector("img") || !g.textContent.trim()) g.set_content(VIDE);
  });
  let galerie = 0, universPoses = false, apropos = 0, banniere = 0;
  const suivante = () => {
    const i = galerie++ % (NB_GALERIE + PRODUITS_MAX);
    return i < NB_GALERIE ? `galerie-${i + 1}` : `produit-${i - NB_GALERIE + 1}`;
  };
  for (const s of sections(racine)) {
    const imgs = s.querySelectorAll("img").filter((i) => estExemple(i) && !dansGrille(i));
    if (!imgs.length) continue;
    if (s.querySelector("h1")) { for (const i of imgs) poser(i, c, banniere++ ? suivante() : "banniere"); continue; }
    const tuiles = imgs.map((i) => tuileDe(i, s));
    if (!universPoses && imgs.length > 1 && c.univers?.length && tuiles.every((t) => libelleDe(t))) {
      universPoses = true;
      imgs.forEach((i, n) => {
        const nom = c.univers![n];
        // Plus de rayons d'exemple que d'univers réels : les rayons en trop disparaissent.
        if (!nom) { tuiles[n].remove(); return; }
        poser(i, c, `univers-${n + 1}`);
        const titre = libelleDe(tuiles[n])!;
        titre.set_content(echapper(nom));
        // Petite étiquette de l'ancien rayon au-dessus du titre (« Cheveux » sur « Soin Corps ») : retirée.
        const etiquette = titre.previousElementSibling;
        if (etiquette?.tagName === "SPAN" && !etiquette.children.length && /\p{L}{3}/u.test(etiquette.text)) etiquette.remove();
      });
      continue;
    }
    for (const i of imgs) poser(i, c, imgs.length === 1 && !apropos++ ? "apropos" : suivante());
  }
  for (const i of racine.querySelectorAll("img").filter((x) => estExemple(x) && !dansGrille(x))) poser(i, c, suivante());
  return racine.toString();
}

/**
 * Designs sans photo : l'image de la boutique recouvre l'illustration de leur bannière (bague, canette,
 * gant…), qui reste dessous et réapparaît si aucune image n'a pu être créée ; une section d'images est ajoutée avant les produits, dans les couleurs du design.
 */
export function ajouterEmplacements(homeHtml: string, c: ContexteDesign): string {
  const racine = parse(homeHtml);
  const vue = racine.firstChild as HTMLElement;
  const h1 = racine.querySelector("h1");
  if (!vue || !h1 || racine.querySelector("img[src^='http']")) return homeHtml;
  const bloc = vue.childNodes.find((n) => (n as HTMLElement).querySelector?.("h1") || n === h1) as HTMLElement | undefined;
  if (!bloc) return homeHtml;

  // Illustration : éléments sans texte qui portent un dessin, hors titre, liens et boutons.
  const dessins = bloc.querySelectorAll("*").filter((el) =>
    !el.closest("h1, a, button, p") && !el.querySelector("h1, a, button, p") && !(el.closest("svg") && el.rawTagName.toLowerCase() !== "svg")
    && (el.rawTagName.toLowerCase() === "svg" || /stage|visual|frame|media|can|shape|card|art|scene|glove|shoe|ball|device|watch|bag/i.test(el.getAttribute("class") ?? "")));
  const racines = dessins.filter((d) => !dessins.some((x) => x !== d && contient(x, d)));
  const cadre = racines.find((d) => d.rawTagName.toLowerCase() !== "svg") ?? null;
  const img = `<img src="${adresseVisuel(c, "banniere")}" alt="" style="width:100%;height:100%;object-fit:cover;display:block">`;
  if (cadre) cadre.insertAdjacentHTML("beforeend", `<div data-axso-voile="1" style="position:absolute;inset:0;overflow:hidden;border-radius:inherit">${img}</div>`), cadre.setAttribute("style", `${cadre.getAttribute("style") ?? ""};position:relative;min-height:280px;overflow:hidden`);

  const u = c.univers ?? [];
  const tuile = (cle: string, titre?: string) => `<figure style="margin:0"><div style="aspect-ratio:4/5;overflow:hidden;border-radius:10px"><img src="${adresseVisuel(c, cle)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block"></div>${titre ? `<figcaption style="margin-top:10px;font-weight:600">${echapper(titre)}</figcaption>` : ""}</figure>`;
  const tuiles = u.length ? u.slice(0, 4).map((t, i) => tuile(`univers-${i + 1}`, t)) : [1, 2, 3].map((i) => tuile(`galerie-${i}`));
  const large = cadre ? "" : `<div style="aspect-ratio:16/9;overflow:hidden;border-radius:10px;margin-bottom:24px">${img}</div>`;
  const section = `<section class="section" data-axso-visuels="1" style="display:block;padding:48px 24px;max-width:1240px;margin:0 auto;width:100%;box-sizing:border-box">${large}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:20px">${tuiles.join("")}</div></section>`;
  bloc.insertAdjacentHTML("afterend", section);
  return racine.toString();
}

function contient(parent: HTMLElement, enfant: HTMLElement) {
  for (let p = enfant.parentNode as HTMLElement | null; p; p = p.parentNode as HTMLElement | null) if (p === parent) return true;
  return false;
}

// ─── Textes ──────────────────────────────────────────────────────────────────

const TEXTES = "h2,h3,h4,p,span,b,strong,summary,figcaption,li,small,label,a,div";
function feuilles(racine: HTMLElement): HTMLElement[] {
  return racine.querySelectorAll(TEXTES).filter((el) => !dansGrille(el) && !el.closest("h1, svg, script, style, form, .logo, [data-axso-nom]") && !el.textContent.includes("©") && el.children.length === 0 && /\p{L}{3}/u.test(el.textContent));
}
const net = (el: HTMLElement) => el.textContent.trim().replace(/\s+/g, " ");

/** Textes du design à soumettre à l'IA, sans doublon. */
export function textesDuDesign(html: string[]): string[] {
  return [...new Set(html.flatMap((h) => feuilles(parse(h)).map(net)))].filter((t) => t.length <= 400);
}

/** Un texte proposé par l'IA n'est gardé que s'il ne promet et n'invente rien. */
export function texteAcceptable(avant: string, apres: unknown): apres is string {
  if (typeof apres !== "string") return false;
  const t = apres.trim();
  if (!t || /[<>{}]|https?:/i.test(t) || t.length > Math.max(40, avant.length * 1.6)) return false;
  const nombres = (x: string): string[] => x.match(/\d+/g) ?? [];
  if (nombres(t).some((n) => !nombres(avant).includes(n))) return false;
  return !/(garanti|gratuit|certifi|n°\s?1|meilleur|fcfa|%|rembours)/i.test(t) || /(garanti|gratuit|certifi|meilleur|fcfa|%|rembours)/i.test(avant);
}

/** Textes du design que quitte la boutique (ceux de l'IA et ceux écrits par le marchand), repris sur le nouveau. */
export interface AnciensTextes { hero: { titre?: string; surtitre?: string; paragraphe?: string; bouton?: string }; textes: string[] }

/** Relève les textes d'un design : bannière (titre, surtitre, accroche, bouton) et tous les autres textes. */
export function releverTextes(html: string[]): AnciensTextes {
  const hero: AnciensTextes["hero"] = {};
  for (const h of html) {
    const h1 = parse(h).querySelector("h1");
    if (!h1) continue;
    const entete = h1.closest("section, header") ?? (h1.parentNode as HTMLElement);
    const tous = entete.querySelectorAll("*"), i = tous.indexOf(h1), dansH1 = new Set(h1.querySelectorAll("*"));
    const textes = tous.filter((e) => e !== h1 && !dansH1.has(e) && e.childNodes.some((n) => n.nodeType === 3 && /\p{L}{2}/u.test(n.text)));
    const avant = textes.filter((e) => tous.indexOf(e) < i), apres = textes.filter((e) => tous.indexOf(e) > i);
    const garde = (e?: HTMLElement) => (e ? net(e) || undefined : undefined);
    hero.titre = garde(h1);
    hero.surtitre = garde(avant.filter((e) => e.tagName !== "A" && e.tagName !== "BUTTON").pop()); // le plus proche du titre
    hero.paragraphe = garde(apres.find((e) => e.tagName === "P" && !e.children.length) ?? apres.find((e) => e.tagName === "P"));
    hero.bouton = garde(apres.find((e) => e.tagName === "A" && e.classList.contains("btn-primary")) ?? apres.find((e) => e.tagName === "A" || e.tagName === "BUTTON"));
    break;
  }
  return { hero, textes: textesDuDesign(html).slice(0, 150) };
}

/** Texte de l'IA : un texte déjà validé de la boutique est repris tel quel, sinon mêmes garde-fous que texteAcceptable. */
export function repriseAcceptable(avant: string, apres: unknown, valides: Set<string>): apres is string {
  return typeof apres === "string" && ((valides.has(apres.trim()) && !/[<>{}]/.test(apres)) || texteAcceptable(avant, apres));
}

/** Remplace les textes encore identiques à l'original du design : ceux modifiés par le marchand restent. */
export function remplacerTextes(html: string, table: Record<string, string>): string {
  const racine = parse(html);
  let change = false;
  for (const el of feuilles(racine)) {
    const neuf = Object.hasOwn(table, net(el)) ? table[net(el)] : undefined;
    if (neuf) { el.set_content(echapper(neuf)); change = true; }
  }
  return change ? racine.toString() : html;
}

/**
 * Adresses → images au rendu de la vitrine. `etats` : image prête (url), « base » (modèles sans réponse)
 * ou absente (en cours : l'adresse reste, la route sert un fond). Une section ou un voile ajouté à un
 * design sans photo disparaît quand il n'a rien à montrer.
 */
export function resoudreAdresses(html: string, tenantId: string, etats: Record<string, { url?: string | null; base?: boolean }>): string {
  if (!html.includes(PREFIXE)) return html;
  let sortie = html.replace(RE_ADRESSE, (tout, t: string, cle: string, _c, base?: string) => {
    if (t !== tenantId) return tout;
    const e = etats[cle];
    if (e?.url && !e.url.startsWith("data:")) return e.url.replace(/"/g, "&quot;");
    return (e?.base && base && imageDeBase(base)) || tout;
  });
  if (sortie.includes("data-axso-")) {
    const racine = parse(sortie);
    const vide = (el: HTMLElement) => el.querySelectorAll("img").every((i) => {
      const cle = i.getAttribute("src")?.match(/\/api\/visuels-ia\/[a-z0-9]+\/([a-z]+(?:-\d+)?)/)?.[1];
      return !!cle && !!etats[cle]?.base && !etats[cle]?.url;
    });
    for (const el of racine.querySelectorAll("[data-axso-visuels], [data-axso-voile]")) if (vide(el)) el.remove();
    sortie = racine.toString();
  }
  return sortie;
}

export const nomsUnivers = (f: Fiche | null) => f?.univers.map((u) => u.titre) ?? [];
