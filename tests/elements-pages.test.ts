// Réglages par élément des pages catalogue, commande, À propos, contact et fiche (lib/elements-pages.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cssElementsPage } from "@/lib/elements-pages";
import { resolveThemeConfig } from "@/lib/theme-config";
import { pageDepuisChemin } from "@/lib/pages-boutique";

const SEL = ".axs-store>div:nth-of-type(1)>h1:nth-of-type(1)";

test("le style d'un élément devient une règle CSS sur son chemin, mobile compris", () => {
  const css = cssElementsPage({ styles: { [SEL]: { base: { couleur: "#f00" }, mobile: { taille: "14px" } } } });
  assert.ok(css.includes(`${SEL}{color:#f00 !important;}`));
  assert.ok(css.includes(`@media (max-width:639px){${SEL}{font-size:14px !important;}}`), "mobile sans conteneur de référence");
  assert.ok(css.includes(`@container (max-width:639px){${SEL}`), "mobile dans la fiche (@container)");
  assert.equal(cssElementsPage(undefined), "");
});

test("un sélecteur ne peut pas sortir de sa règle", () => {
  assert.ok(!cssElementsPage({ styles: { "h1}body{display:none": { base: { couleur: "red" } } } }).includes("}body{"));
});

test("les réglages survivent à la lecture de la config par la vitrine", () => {
  const elementsPages = { catalogue: { styles: { [SEL]: { base: { couleur: "#f00" } } }, contenus: { [SEL]: { texte: "Nos produits" } } } };
  assert.deepEqual(resolveThemeConfig("terre-et-or", { elementsPages }).elementsPages, elementsPages);
});

test("page reconnue avec ou sans le nom de la boutique dans l'adresse (sous-domaine)", () => {
  assert.equal(pageDepuisChemin("ma-boutique", "/ma-boutique/produits"), "catalogue");
  assert.equal(pageDepuisChemin("ma-boutique", "/checkout"), "commande");
  assert.equal(pageDepuisChemin("ma-boutique", "/produits/abc"), "produit");
});

test("Ombre portée : même CSS pour un élément et pour un bloc du Constructeur", async () => {
  const { cssElements, ombreCss } = await import("@/lib/element-styles");
  const { blockStyleToCss } = await import("@/components/storefront/blocks/styleUtils");
  assert.equal(ombreCss("aucune"), "none");
  assert.equal(ombreCss("inconnue"), undefined);
  assert.match(cssElements({ e: { base: { ombre: "forte" } } }, "", false, true), /^e\{box-shadow:0 16px 40px rgba\(0,0,0,0\.24\) !important;\}$/);
  assert.equal(blockStyleToCss({ ombre: { niveau: "legere", couleur: "#F5A623" } }).boxShadow, "0 1px 3px color-mix(in srgb, #F5A623 24%, transparent)");
});

test("Bloc avec un fond : marge intérieure par défaut (contenu décollé des bords), sauf marge réglée ou bouton", async () => {
  const { cssElements } = await import("@/lib/element-styles");
  const css = cssElementsPage({ styles: { [SEL]: { base: { fond: "#0f766e" } } } });
  assert.ok(css.includes(`${SEL}:not(a,button,`) && css.includes("padding:clamp(16px,4cqw,40px) !important"));
  assert.ok(!cssElements({ b: { base: { fond: "#0f766e", paddingHaut: "0" } } }, "", false).includes("clamp("));
  assert.ok(!cssElements({ b: { base: { couleur: "#f00" } } }, "", false).includes("clamp("));
});

test("Bloc de page avec un fond : fond jusqu'aux bords de l'écran, contenu à sa place", async () => {
  const { cssElements } = await import("@/lib/element-styles");
  const css = cssElements({ b: { base: { fond: "#0f766e" } } }, "", false, true);
  assert.ok(css.includes("b[data-axs-bloc]{margin-left:calc(50% - 50cqw) !important;"));
  assert.ok(css.includes("padding-left:calc(calc(50cqw - 50%) + clamp(16px,4cqw,40px)) !important"));
  assert.ok(!cssElements({ b: { base: { fond: "#0f766e", largeur: "50%" } } }, "", false, true).includes("data-axs-bloc"), "largeur réglée : respectée");
  assert.ok(!cssElements({ b: { base: { couleur: "#f00" } } }, "", false, true).includes("data-axs-bloc"), "sans fond : inchangé");
});

test("Fiche produit : chaque produit garde ses réglages d'éléments, sinon ceux du template global", async () => {
  const { reglagesFiche, cleFiche } = await import("@/lib/elements-pages");
  const pages = { produit: { styles: { a: { base: { fond: "#111111" } } } }, [cleFiche("p1")]: { styles: { a: { base: { fond: "#222222" } } } } };
  assert.equal(reglagesFiche(pages, "p1"), pages["produit:p1"]);
  assert.equal(reglagesFiche(pages, "p2"), pages.produit);
  assert.equal(reglagesFiche(pages, null), pages.produit);
});
