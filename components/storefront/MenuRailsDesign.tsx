"use client";

import { useEffect, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { StyleCss } from "./StyleCss";
import { adapterAuConteneur } from "@/lib/scope-css";

// Comportements communs à TOUS les designs AXSO importés (Templates/*.html),
// dont le script d'origine n'est jamais exécuté. Monté une fois par le layout
// de la vitrine ; éléments ajoutés après l'hydratation (le HTML du design,
// enregistré en base, n'est pas modifié) :
//  - menu mobile : bouton « menu » dans l'en-tête, les liens (Accueil,
//    Boutique, À propos, Contact…) s'ouvrent en panneau sous l'en-tête ;
//  - rangées qui défilent à l'horizontale (produits, catégories…) : flèches
//    gauche/droite sur ordinateur (au doigt, le glisser suffit).
const EMBED = "[data-axs-embed-html]";
const OUVERT = "data-axs-menu-mobile";
const BURGER = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`;
const CROIX = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
const chevron = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// Couleur de fond de l'en-tête, rendue opaque (en-têtes translucides « verre ») :
// le panneau du menu la reprend sans laisser voir la page dessous.
function fondVisible(el: HTMLElement | null): string {
  for (; el; el = el.parentElement) {
    const c = getComputedStyle(el).backgroundColor;
    if (!c.startsWith("rgb")) { if (c && c !== "transparent") return c; continue; } // color(srgb …) d'un color-mix
    const [r, g, b, a = 1] = (c.match(/[\d.]+/g) ?? []).map(Number);
    if (a > 0 && b !== undefined) return `rgb(${r},${g},${b})`;
  }
  return "#fff";
}

function basculer(entete: Element, ouvrir: boolean) {
  entete.toggleAttribute(OUVERT, ouvrir);
  const b = entete.querySelector("[data-axs-menu-btn]");
  if (!b) return;
  b.setAttribute("aria-expanded", String(ouvrir));
  b.setAttribute("aria-label", ouvrir ? "Fermer le menu" : "Ouvrir le menu");
  b.innerHTML = ouvrir ? CROIX : BURGER;
}

// Designs « appli » (ORBITE, BRAISE, ROSÉE, KOLA, ZENITH, PRISME, CASA, BAZAR, repérés par .brand) déjà
// enregistrés en base : leur recherche d'en-tête passe dans la page et le menu remonte sur la ligne du
// logo (les modèles, Templates/*.html, sont corrigés pour les nouvelles boutiques ; le CSS plus bas fait le reste).
function rangerEntete(entete: HTMLElement) {
  if (!entete.querySelector(".brand")) return;
  const rangee = entete.querySelector<HTMLElement>(":scope > .search-row");
  if (rangee) { rangee.style.paddingTop = "14px"; entete.after(rangee); }
  const nav = entete.querySelector<HTMLElement>(":scope > nav"), barre = entete.querySelector(":scope > .bar"), actions = barre?.querySelector(":scope > .actions");
  if (nav && barre && actions) barre.insertBefore(nav, actions);
}

// En-têtes « logo | menu | boutons » (la plupart des designs : flex + space-between, ou menu en
// margin:auto) : le menu s'y plaçait au milieu de l'espace LIBRE, donc décalé selon la longueur
// du nom de la boutique et le nombre de boutons ajoutés (pays, compte, favoris…) — jusqu'à 90 px.
// Les trois zones sont repérées ici ; le CSS (ordinateur) en fait une grille où le menu est centré
// sur la page tant que tout tient sur une ligne, sans jamais chevaucher le nom ni les boutons.
const CACHE = "[data-axs-panier-retire],[data-axs-menu-btn],script,style,template";
function repererZones(entete: HTMLElement) {
  const nav = entete.querySelector<HTMLElement>("nav");
  const ligne = nav?.parentElement;
  // Ligne déjà en grille (CARAT, LISIÈRE, KIOSQUE… : nom au centre ou menu déjà centré) : gardée telle quelle.
  if (!nav || !ligne || ligne.hasAttribute("data-axs-3zones") || getComputedStyle(ligne).display !== "flex") return;
  const zones = [...ligne.children].filter((el) => el === nav || (!el.matches(CACHE) && getComputedStyle(el).display !== "none" && !/absolute|fixed/.test(getComputedStyle(el).position)));
  const [logo, menu, actions] = zones;
  if (zones.length !== 3 || menu !== nav || !logo.matches(":is(.logo,[data-axso-nom]), :has(.logo,[data-axso-nom])")) return;
  ligne.setAttribute("data-axs-3zones", "");
  logo.setAttribute("data-axs-zone", "logo");
  nav.setAttribute("data-axs-zone", "menu");
  actions.setAttribute("data-axs-zone", "actions");
}

function poserMenus(racine: ParentNode = document) {
  racine.querySelectorAll<HTMLElement>(`${EMBED} header`).forEach((entete, i) => {
    rangerEntete(entete);
    repererZones(entete);
    const nav = entete.querySelector("nav");
    // Menu « Minimal » (NavigationDesign) : il a déjà son bouton.
    if (!nav || nav.querySelectorAll("a").length < 2 || entete.querySelector("[data-axs-burger], [data-axs-menu-btn]")) return;
    if (!nav.id) nav.id = `axs-menu-${i}`;
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("data-axs-menu-btn", "");
    b.setAttribute("aria-controls", nav.id);
    // Avec les boutons de droite (recherche, panier…), sinon à côté du logo.
    const groupe = entete.querySelector(".nav-right, .actions") ?? entete.querySelector(".logo, [data-axso-nom]")?.parentElement ?? entete;
    groupe.appendChild(b);
    // « Mon compte » en texte prend la place du nom sur téléphone : il passe dans le menu.
    const compte = entete.querySelector<HTMLAnchorElement>(":is(.nav-right, .actions) > a[href*='compte']:not(:has(svg))");
    if (compte && !nav.querySelector("a[href*='compte']")) {
      const copie = compte.cloneNode(true) as HTMLAnchorElement;
      copie.setAttribute("data-axs-menu-copie", "");
      compte.setAttribute("data-axs-menu-texte", "");
      const liste = nav.querySelector("ul");
      if (liste) { const li = document.createElement("li"); li.setAttribute("data-axs-menu-copie", ""); li.appendChild(copie); liste.appendChild(li); } else nav.appendChild(copie);
    }
    entete.setAttribute("data-axs-menu", "");
    if (getComputedStyle(entete).position === "static") entete.style.position = "relative";
    entete.style.setProperty("--axs-menu-fond", fondVisible(entete));
    basculer(entete, false);
  });
}

// Nom de la boutique : en entier, sur 2 lignes au plus et sans pousser les liens
// du menu hors de vue — la taille baisse au besoin (16 px minimum).
function ajusterNoms() {
  // Ordinateur : menu centré (grille, data-axs-3zones) s'il tient sur une ligne avec le nom et les
  // boutons ; sinon disposition d'origine du design (data-axs-serre) ; et si là encore les liens
  // se coupent (« ACC/UEIL ») ou débordent, menu replié derrière le bouton, comme sur téléphone.
  const range = document.createRange();
  const coupe = (a: Element) => {
    range.selectNodeContents(a);
    const hauts = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
    return hauts.length > 1 && Math.max(...hauts) - Math.min(...hauts) > parseFloat(getComputedStyle(a).fontSize);
  };
  document.querySelectorAll<HTMLElement>(`${EMBED} header`).forEach((h) => {
    const nav = h.querySelector("nav"), ligne = h.matches("[data-axs-3zones]") ? h : h.querySelector<HTMLElement>("[data-axs-3zones]");
    ligne?.removeAttribute("data-axs-serre"); h.removeAttribute("data-axs-replie");
    if (!nav || matchMedia("(max-width:900px)").matches) return;
    // Débordement de la grille (jusque dans la marge intérieure de l'en-tête) : trop serré.
    const fin = ligne && ligne.getBoundingClientRect().right - parseFloat(getComputedStyle(ligne).paddingRight);
    if (ligne && [...ligne.children].some((z) => z.getBoundingClientRect().right > fin! + 1)) ligne.setAttribute("data-axs-serre", "");
    if (h.hasAttribute("data-axs-menu") && (nav.scrollWidth > nav.clientWidth + 1 || [...nav.querySelectorAll("a")].some(coupe))) h.setAttribute("data-axs-replie", "");
  });
  document.querySelectorAll<HTMLElement>(`${EMBED} header :is(.logo, [data-axso-nom])`).forEach((nom) => {
    nom.style.fontSize = "";
    nom.style.letterSpacing = nom.style.marginRight = "";
    const style = getComputedStyle(nom);
    let taille = parseFloat(style.fontSize);
    // Ordinateur : les liens du menu (rangée défilante) ne doivent pas être poussés hors de vue.
    const nav = nom.closest("header")?.querySelector("nav");
    const trop = () => nom.offsetHeight > taille * 2.7 || nom.scrollWidth > nom.clientWidth + 1 || (!!nav && nav.scrollWidth > nav.clientWidth);
    // Lettres très espacées (CARAT, DEMEURE…) : on resserre d'abord.
    if (trop() && parseFloat(style.letterSpacing) > taille * 0.1) { nom.style.letterSpacing = "0.08em"; nom.style.marginRight = "0"; }
    while (taille > 16 && trop()) { taille -= 1; nom.style.fontSize = `${taille}px`; }
  });
}

// Flèches d'une rangée horizontale, posées par-dessus (position absolue dans
// son parent : la mise en page du design ne bouge pas). Renvoie le nettoyage.
function poserFleches(rail: HTMLElement): () => void {
  const parent = rail.parentElement!;
  const remettre = getComputedStyle(parent).position === "static";
  if (remettre) parent.style.position = "relative";
  const bloc = document.createElement("div");
  bloc.setAttribute("data-axs-rail-nav", "");
  const bouton = (sens: -1 | 1) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-label", sens < 0 ? "Faire défiler vers la gauche" : "Faire défiler vers la droite");
    b.setAttribute(sens < 0 ? "data-axs-rail-prec" : "data-axs-rail-suiv", "");
    b.innerHTML = chevron(sens < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7");
    b.addEventListener("click", () => {
      const doux = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      rail.scrollBy({ left: sens * Math.max(rail.clientWidth * 0.8, 200), behavior: doux ? "smooth" : "auto" });
    });
    bloc.appendChild(b);
    return b;
  };
  const prec = bouton(-1), suiv = bouton(1);
  rail.after(bloc);
  const maj = () => {
    const max = rail.scrollWidth - rail.clientWidth;
    bloc.hidden = max <= 4;
    prec.hidden = rail.scrollLeft <= 4;
    suiv.hidden = rail.scrollLeft >= max - 4;
    bloc.style.left = `${rail.offsetLeft}px`;
    bloc.style.width = `${rail.offsetWidth}px`;
    bloc.style.top = `${rail.offsetTop + rail.offsetHeight / 2}px`;
  };
  maj();
  const obs = new ResizeObserver(maj);
  obs.observe(rail);
  rail.addEventListener("scroll", maj, { passive: true });
  rail.addEventListener("load", maj, true); // images chargées : la rangée s'allonge
  return () => {
    obs.disconnect();
    rail.removeEventListener("scroll", maj);
    rail.removeEventListener("load", maj, true);
    bloc.remove();
    if (remettre) parent.style.position = "";
  };
}

function poserRails(): () => void {
  const nettoyages: (() => void)[] = [];
  document.querySelectorAll<HTMLElement>(`${EMBED} :is(div, ul, ol, section, nav)`).forEach((el) => {
    if (el.closest("header") || !el.parentElement || !/auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    nettoyages.push(poserFleches(el));
  });
  return () => nettoyages.forEach((n) => n());
}

export function MenuRailsDesign() {
  const chemin = usePathname();

  useEffect(() => {
    let image = 0;
    const ajuster = () => { cancelAnimationFrame(image); image = requestAnimationFrame(ajusterNoms); };
    // Zones de l'en-tête qui changent de taille après coup (pastille pays, favoris, polices) : on remesure.
    const obs = new ResizeObserver(ajuster);
    const suivre = requestAnimationFrame(() => document.querySelectorAll(`${EMBED} header [data-axs-zone]`).forEach((z) => obs.observe(z)));
    ajuster();
    document.fonts?.ready.then(ajuster);
    addEventListener("resize", ajuster);
    return () => { cancelAnimationFrame(image); cancelAnimationFrame(suivre); obs.disconnect(); removeEventListener("resize", ajuster); };
  }, [chemin]);

  useEffect(() => {
    poserMenus();
    document.querySelectorAll(`${EMBED} header[${OUVERT}]`).forEach((h) => basculer(h, false));
    // Flèches : ordinateur seulement (souris), une fois la page mise en page.
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let nettoyer = () => {};
    const t = setTimeout(() => { nettoyer = poserRails(); }, 150);
    return () => { clearTimeout(t); nettoyer(); };
  }, [chemin]);

  // Ouverture / fermeture : bouton, clic sur un lien du menu ou en dehors, Échap.
  useEffect(() => {
    const onClic = (e: MouseEvent) => {
      const cible = e.target as Element | null;
      const bouton = cible?.closest?.("[data-axs-menu-btn]");
      if (bouton) { const h = bouton.closest("header")!; basculer(h, !h.hasAttribute(OUVERT)); return; }
      document.querySelectorAll(`header[${OUVERT}]`).forEach((h) => { if (!h.contains(cible) || cible?.closest("nav a")) basculer(h, false); });
    };
    const onTouche = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      document.querySelectorAll<HTMLElement>(`header[${OUVERT}]`).forEach((h) => { basculer(h, false); h.querySelector<HTMLElement>("[data-axs-menu-btn]")?.focus(); });
    };
    document.addEventListener("click", onClic);
    document.addEventListener("keydown", onTouche);
    return () => { document.removeEventListener("click", onClic); document.removeEventListener("keydown", onTouche); };
  }, []);

  return <StyleCss css={CSS} />;
}

// Largeur où les designs masquent (ou alignent mal) leurs liens d'en-tête : 880-900 px.
// 12 designs posent « body{overflow-x:hidden} », appliqué ici au bloc du design : il devenait
// une zone de défilement haute comme l'en-tête et coupait le menu ouvert. `clip` coupe pareil
// à l'horizontale sans créer de zone de défilement (le menu et l'en-tête collant restent visibles).
const APPLI = `${EMBED} header:has(.brand)`;
// Menu replié derrière le bouton (téléphone, ou ordinateur trop serré) ; h = en-tête concerné.
const replie = (h: string) => ``
  + `${h} [data-axs-menu-btn]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;margin:0 -8px 0 4px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}`
  + `${h} [data-axs-menu-btn]:focus-visible{outline:2px solid currentColor;outline-offset:-2px}`
  + `${h} nav{display:none!important}`
  // Le bouton menu s'ajoute aux icônes de droite : on les resserre pour qu'il reste à l'écran
  // (sélecteur de devise réduit à « XAF », sans globe ni flèche).
  + `${h} :is(.nav-right,.actions){gap:4px!important;flex-wrap:nowrap}`
  // Logo, recherche et menu sur une seule ligne (VOLT, entre autres, passait à la ligne sur téléphone).
  + `${h} :has(>:is(.logo,[data-axso-nom])){flex-wrap:nowrap!important}`
  + `${h} :is(.logo,[data-axso-nom]){flex:0 1 auto;min-width:0}`
  + `${h} :is(.nav-right,.actions){margin-left:auto}`
  + `${h} [data-axs-pays] svg{display:none}`
  + `${h} [data-axs-menu-texte]{display:none!important}${h} [data-axs-menu-copie]{display:block}`
  + `${h}[${OUVERT}]{z-index:60}`
  + `${h}[${OUVERT}] nav{display:flex!important;flex-direction:column;align-items:stretch;gap:0;position:absolute;top:100%;left:0;right:0;width:auto;max-height:calc(100dvh - 120px);overflow:auto;margin:0;padding:4px 20px 12px;border:0;border-radius:0 0 18px 18px;background:var(--axs-menu-fond,#fff);opacity:1;backdrop-filter:none;box-shadow:0 16px 32px rgba(0,0,0,.14);z-index:60;transform:none}`
  + `${h}[${OUVERT}] nav ul{display:flex!important;flex-direction:column;gap:0;margin:0;padding:0;list-style:none}`
  + `${h}[${OUVERT}] nav a{display:block;margin:0;padding:14px 0;border:0;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);border-radius:0;background:transparent;box-shadow:none;white-space:normal;font-size:max(1em,15px)}`
;

export const CSS = `${EMBED}{overflow-x:clip!important;overflow-y:visible!important}`
  // Designs « appli » : ni carré-icône ni slogan à la place du logo, pas de recherche dans l'en-tête ;
  // logo et nom de la boutique côte à côte ; menu sur la ligne du logo (déplacé par rangerEntete).
  + `${APPLI} :is(.brand-mark,.brand-tag,.brand-sub,.head-search,.hsearch){display:none!important}${APPLI} .logo::before{display:none!important}`
  + `${APPLI} .logo{display:inline-flex!important;align-items:center;gap:0}`
  + `${APPLI} .bar>nav{margin:0 auto!important;padding:0!important;max-width:none!important;min-width:0;overflow-x:auto;scrollbar-width:none}`
  // Pastille pays / devise : même hauteur et même style que les boutons ronds voisins.
  + `${APPLI} [data-axs-pays]>*{min-height:44px;padding:0 14px!important;gap:6px!important;border-radius:999px!important;font-size:13px!important;background:var(--couleur-surface,#fff);border:1px solid color-mix(in srgb,currentColor 14%,transparent)!important;box-shadow:var(--ombre,0 1px 3px rgba(0,0,0,.08))}`
  + `${EMBED} :is([data-axs-menu-btn],[data-axs-menu-copie]){display:none}`
  // Trois zones (repererZones) : nom | menu centré sur la page | boutons, chacun à sa largeur, sur une
  // ligne (jamais de chevauchement). Trop serré (data-axs-serre, ajusterNoms) : disposition d'origine.
  + `@media (min-width:901px){${EMBED} [data-axs-3zones]:not([data-axs-serre]){display:grid!important;grid-template-columns:minmax(max-content,1fr) max-content minmax(max-content,1fr)!important;align-items:center!important;column-gap:24px!important;justify-content:stretch!important}`
  + `${EMBED} [data-axs-3zones]:not([data-axs-serre])>[data-axs-zone]{grid-row:1;margin-left:0!important;margin-right:0!important}`
  + `${EMBED} [data-axs-3zones]:not([data-axs-serre])>[data-axs-zone=logo]{grid-column:1;justify-self:start;white-space:nowrap}`
  + `${EMBED} [data-axs-3zones]:not([data-axs-serre])>[data-axs-zone=menu]{grid-column:2;justify-self:center}`
  + `${EMBED} [data-axs-3zones]:not([data-axs-serre])>[data-axs-zone=actions]{grid-column:3;justify-self:end}}`
  + `@media (max-width:900px){${replie(`${EMBED} header[data-axs-menu]`)}`
  + `${APPLI} [data-axs-pays]>*{min-height:40px;padding:0 10px!important}`
  + `}`
  // Ordinateur trop serré pour le menu (ajusterNoms) : replié comme sur téléphone.
  + replie(`${EMBED} header[data-axs-menu][data-axs-replie]`)
  + `[data-axs-rail-nav]{position:absolute;height:0;z-index:3;pointer-events:none}`
  + `[data-axs-rail-nav][hidden],[data-axs-rail-nav] button[hidden]{display:none!important}`
  + `[data-axs-rail-nav] button{position:absolute;top:0;transform:translateY(-50%);width:44px;height:44px;border-radius:999px;border:1px solid rgba(0,0,0,.08);background:rgba(255,255,255,.94);color:#111;display:flex;align-items:center;justify-content:center;cursor:pointer;pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.14);transition:transform .15s,box-shadow .15s;padding:0}`
  + `[data-axs-rail-nav] button:hover{transform:translateY(-50%) scale(1.06);box-shadow:0 6px 18px rgba(0,0,0,.18)}`
  + `[data-axs-rail-nav] button:focus-visible{outline:2px solid #111;outline-offset:2px}`
  + `[data-axs-rail-prec]{left:8px}[data-axs-rail-suiv]{right:8px}`
  + `@media (hover:none),(pointer:coarse){[data-axs-rail-nav]{display:none!important}}`;

// Constructeur : l'aperçu mobile est un bloc de 390 px dans la page, pas un écran de
// téléphone — le menu suit la largeur de l'aperçu (@container) au lieu de l'écran.
// Un clic sur le bouton ouvre / ferme le menu sans sélectionner d'élément.
const CSS_APERCU = adapterAuConteneur(CSS);

export function MenuMobileApercu({ racine }: { racine: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    const el = racine.current;
    if (!el) return;
    let image = 0;
    const poser = () => { cancelAnimationFrame(image); image = requestAnimationFrame(() => poserMenus(el)); };
    poser();
    // Sections ajoutées, retirées ou modifiées : le HTML du design est remplacé.
    const obs = new MutationObserver(poser);
    obs.observe(el, { childList: true, subtree: true });
    const onClic = (e: MouseEvent) => {
      const cible = e.target as Element | null;
      const bouton = cible?.closest?.("[data-axs-menu-btn]");
      if (bouton) {
        e.stopPropagation();
        const h = bouton.closest("header")!;
        basculer(h, !h.hasAttribute(OUVERT));
        return;
      }
      el.querySelectorAll(`header[${OUVERT}]`).forEach((h) => { if (!h.contains(cible) || cible?.closest("nav a")) basculer(h, false); });
    };
    el.addEventListener("click", onClic, true);
    return () => { cancelAnimationFrame(image); obs.disconnect(); el.removeEventListener("click", onClic, true); };
  }, [racine]);
  return <StyleCss css={CSS_APERCU} />;
}
