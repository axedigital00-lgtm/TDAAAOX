"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { StyleCss } from "./StyleCss";
import type { Diapo, DiaporamaVitrine } from "@/lib/diaporama";

// Bannière en diaporama (lib/diaporama.ts) : la carte de bannière du design
// reste en place, on y change textes, bouton et image d'une diapositive à
// l'autre (fondu). Points cliquables, flèches, glisser au doigt, défilement
// automatique (en pause au survol, au focus, onglet caché, mouvement réduit).
// Vitrine seulement : dans le Constructeur, le HTML de l'aperçu est enregistré
// tel quel, il ne doit jamais être modifié par ce script.
const chevron = (d: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function monter(section: HTMLElement, cfg: DiaporamaVitrine): (() => void) | null {
  const points = section.querySelector<HTMLElement>(".hero-card > :is(.hero-dots, .dots)");
  const carte = points?.parentElement;
  const txt = carte?.querySelector<HTMLElement>(".hero-txt");
  if (!points || !carte || !txt) return null;
  const media = carte.querySelector<HTMLElement>(".hero-media");
  const n = cfg.diapos.length;
  const pointsHtml = points.innerHTML;

  // Éléments changés d'une diapositive à l'autre (BAZAR : le h1 est le nom de la boutique, le titre est .hero-title).
  const surtitre = txt.querySelector<HTMLElement>(".eyebrow");
  const titre = txt.querySelector<HTMLElement>(".hero-title") ?? txt.querySelector<HTMLElement>("h1, h2");
  const texte = txt.querySelector<HTMLElement>(".hero-desc") ?? [...txt.querySelectorAll<HTMLElement>("p")].find((p) => p !== titre && !p.closest(".hero-cta"));
  const [bouton, ...autresBoutons] = [...txt.querySelectorAll<HTMLElement>(".hero-cta :is(a, button)")];
  const [image, ...autresImages] = [...(media?.querySelectorAll<HTMLImageElement>("img") ?? [])];
  // Image dans une tuile (BAZAR) : c'est la tuile qu'on masque ou qu'on étend.
  const cadre = (img: HTMLElement) => (img.parentElement && img.parentElement !== media && img.parentElement.children.length === 1 ? img.parentElement : img);
  const autresCadres = autresImages.map(cadre);
  const cadrePrincipal = image && cadre(image);
  const naturelle = !!image && getComputedStyle(image).objectFit === "fill"; // ZENITH : image détourée à sa taille naturelle

  const textes = [surtitre, titre, texte, bouton, ...autresBoutons].filter((e): e is HTMLElement => !!e);
  const origine = {
    html: textes.map((e) => [e, e.innerHTML, e.style.display] as const),
    cadres: autresCadres.map((e) => [e, e.style.display] as const),
    href: bouton?.getAttribute("href"),
    img: image && { src: image.getAttribute("src"), srcset: image.getAttribute("srcset"), alt: image.getAttribute("alt") },
  };

  const remplir = (el: HTMLElement | null | undefined, v?: string) => { if (!el) return; el.textContent = v ?? ""; el.style.display = v ? "" : "none"; };
  const afficherDiapo = (d: Diapo) => {
    origine.html.forEach(([e, html, display]) => { e.innerHTML = html; e.style.display = display; });
    origine.cadres.forEach(([e, display]) => { e.style.display = display; });
    if (bouton && origine.href != null) bouton.setAttribute("href", origine.href);
    if (image && origine.img) {
      for (const [k, v] of Object.entries(origine.img)) v == null ? image.removeAttribute(k) : image.setAttribute(k, v);
      image.style.objectFit = image.style.maxHeight = "";
      if (cadrePrincipal) cadrePrincipal.style.gridColumn = cadrePrincipal.style.gridRow = "";
    }
    if (d.origine) return;
    remplir(surtitre, d.surtitre);
    remplir(titre, d.titre);
    remplir(texte, d.texte);
    remplir(bouton, d.bouton);
    if (bouton && d.lien) bouton.setAttribute("href", d.lien);
    autresBoutons.forEach((b) => { b.style.display = "none"; });
    if (image && d.image) {
      image.removeAttribute("srcset");
      image.src = d.image;
      image.alt = d.titre ?? "";
      if (naturelle) { image.style.objectFit = "contain"; image.style.maxHeight = "88%"; }
      autresCadres.forEach((c) => { c.style.display = "none"; });
      if (cadrePrincipal && autresCadres.length) { cadrePrincipal.style.gridColumn = "1 / -1"; cadrePrincipal.style.gridRow = "1 / -1"; }
    }
  };

  // Rien à faire défiler : points masqués (ils ne mènent nulle part).
  if (n < 2) {
    points.style.display = "none";
    return () => { points.style.display = ""; };
  }

  // Points : boutons, avec l'apparence d'origine (1er point = actif, 2e = inactif),
  // relue à chaque changement — certains designs la changent sur téléphone.
  const modele = points.cloneNode(true) as HTMLElement;
  modele.style.display = "none";
  modele.removeAttribute("aria-hidden");
  modele.setAttribute("data-axs-diapo-modele", "");
  points.after(modele);
  points.innerHTML = cfg.diapos.map((_, i) => `<button type="button" aria-label="Diapositive ${i + 1} sur ${n}"><i></i></button>`).join("");
  points.removeAttribute("aria-hidden");
  points.setAttribute("data-axs-diapo-points", "");
  points.setAttribute("role", "group");
  points.setAttribute("aria-label", "Choisir une diapositive");
  if (!cfg.points) points.style.display = "none";

  let nav: HTMLElement | null = null;
  if (cfg.fleches) {
    nav = document.createElement("div");
    nav.setAttribute("data-axs-diapo-nav", "");
    nav.innerHTML = `<button type="button" aria-label="Diapositive précédente" data-sens="-1">${chevron("M15 5l-7 7 7 7")}</button><button type="button" aria-label="Diapositive suivante" data-sens="1">${chevron("M9 5l7 7-7 7")}</button>`;
    carte.appendChild(nav);
  }

  carte.setAttribute("role", "region");
  carte.setAttribute("aria-roledescription", "carrousel");
  carte.setAttribute("aria-label", "Bannière");
  const reduit = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const auto = cfg.auto && !reduit;
  txt.setAttribute("aria-live", auto ? "off" : "polite");
  const fondus = [txt, media].filter((e): e is HTMLElement => !!e);

  let courant = 0, timer = 0, fondu = 0, pause = false;
  const peindrePoints = () => {
    const [a, b] = [...modele.children].map((i) => getComputedStyle(i));
    [...points.children].forEach((btn, i) => {
      const actif = i === courant, s = actif ? a : b ?? a;
      btn.setAttribute("aria-current", String(actif));
      const point = btn.firstElementChild as HTMLElement;
      if (s) { point.style.width = s.width; point.style.background = s.backgroundColor; }
    });
  };
  const precharger = (i: number) => { const src = cfg.diapos[i]?.image; if (src) new Image().src = src; };
  const aller = (i: number) => {
    const cible = (i + n) % n;
    if (cible === courant) return;
    courant = cible;
    peindrePoints();
    precharger((cible + 1) % n);
    clearTimeout(fondu);
    if (reduit) afficherDiapo(cfg.diapos[cible]);
    else {
      fondus.forEach((e) => { e.style.transition = "opacity .25s ease"; e.style.opacity = "0"; });
      fondu = window.setTimeout(() => { afficherDiapo(cfg.diapos[courant]); fondus.forEach((e) => { e.style.opacity = "1"; }); }, 250);
    }
    programmer();
  };
  const programmer = () => {
    clearTimeout(timer);
    if (auto && !pause && !document.hidden) timer = window.setTimeout(() => aller(courant + 1), cfg.vitesse * 1000);
  };
  const suspendre = (v: boolean) => { pause = v; programmer(); };

  const onClic = (e: MouseEvent) => {
    const btn = (e.target as Element).closest("button");
    if (!btn) return;
    if (btn.parentElement === points) aller([...points.children].indexOf(btn));
    else if (btn.parentElement === nav) aller(courant + Number(btn.getAttribute("data-sens")));
  };
  let x0 = 0, y0 = 0;
  const onDebut = (e: TouchEvent) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; suspendre(true); };
  const onFin = (e: TouchEvent) => {
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) aller(courant + (dx < 0 ? 1 : -1));
    suspendre(false);
  };
  const onTouche = (e: KeyboardEvent) => {
    if (!(e.target as Element).closest("[data-axs-diapo-points], [data-axs-diapo-nav]")) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); aller(courant + (e.key === "ArrowRight" ? 1 : -1)); }
  };
  const onEntree = () => suspendre(true), onSortie = () => suspendre(false);
  const onFocusSortie = (e: FocusEvent) => { if (!carte.contains(e.relatedTarget as Node)) suspendre(false); };
  const onVisibilite = () => programmer();

  carte.addEventListener("click", onClic);
  carte.addEventListener("touchstart", onDebut, { passive: true });
  carte.addEventListener("touchend", onFin, { passive: true });
  carte.addEventListener("keydown", onTouche);
  carte.addEventListener("mouseenter", onEntree);
  carte.addEventListener("mouseleave", onSortie);
  carte.addEventListener("focusin", onEntree);
  carte.addEventListener("focusout", onFocusSortie);
  document.addEventListener("visibilitychange", onVisibilite);
  addEventListener("resize", peindrePoints);
  peindrePoints();
  precharger(1);
  programmer();

  return () => {
    clearTimeout(timer); clearTimeout(fondu);
    carte.removeEventListener("click", onClic);
    carte.removeEventListener("touchstart", onDebut);
    carte.removeEventListener("touchend", onFin);
    carte.removeEventListener("keydown", onTouche);
    carte.removeEventListener("mouseenter", onEntree);
    carte.removeEventListener("mouseleave", onSortie);
    carte.removeEventListener("focusin", onEntree);
    carte.removeEventListener("focusout", onFocusSortie);
    document.removeEventListener("visibilitychange", onVisibilite);
    removeEventListener("resize", peindrePoints);
    afficherDiapo(cfg.diapos.find((d) => d.origine) ?? { id: "origine", origine: true });
    fondus.forEach((e) => { e.style.transition = e.style.opacity = ""; });
    nav?.remove(); modele.remove();
    points.innerHTML = pointsHtml;
    points.style.display = "";
    points.setAttribute("aria-hidden", "true");
    ["data-axs-diapo-points", "role", "aria-label"].forEach((a) => points.removeAttribute(a));
    ["role", "aria-roledescription", "aria-label"].forEach((a) => carte.removeAttribute(a));
    txt.removeAttribute("aria-live");
  };
}

export function DiaporamaDesign() {
  const chemin = usePathname();
  useEffect(() => {
    const nettoyages: (() => void)[] = [];
    document.querySelectorAll<HTMLElement>("[data-axs-diaporama]").forEach((section) => {
      try {
        const fin = monter(section, JSON.parse(section.getAttribute("data-axs-diaporama")!));
        if (fin) nettoyages.push(fin);
      } catch { /* réglages illisibles : la bannière reste telle quelle */ }
    });
    return () => nettoyages.forEach((f) => f());
  }, [chemin]);
  return <StyleCss css={CSS} />;
}

const CSS = `[data-axs-diapo-points]>button{all:unset;display:flex;align-items:center;padding:10px 0;margin:-10px 0;cursor:pointer;-webkit-tap-highlight-color:transparent}`
  + `[data-axs-diapo-points]>button>i{transition:width .3s,background-color .3s}`
  + `[data-axs-diapo-points]>button:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:999px}`
  + `[data-axs-diapo-nav]{position:absolute;right:16px;bottom:16px;z-index:3;display:flex;gap:8px}`
  + `[data-axs-diapo-nav] button{width:40px;height:40px;padding:0;border-radius:999px;border:1px solid rgba(0,0,0,.08);background:rgba(255,255,255,.94);color:#111;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.14);transition:transform .15s;-webkit-tap-highlight-color:transparent}`
  + `[data-axs-diapo-nav] button:hover{transform:scale(1.06)}`
  + `[data-axs-diapo-nav] button:focus-visible{outline:2px solid #111;outline-offset:2px}`
  + `@media (max-width:760px){[data-axs-diapo-nav]{right:12px;bottom:10px;gap:6px}[data-axs-diapo-nav] button{width:36px;height:36px}}`;
