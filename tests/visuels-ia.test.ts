// Images IA des boutiques : emplacements sur tous les designs, fiche, file, quota.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MANIFESTE_LIBRAIRIE } from "@/lib/axso-design-manifest";
import { lireTemplate } from "@/lib/templates-design";
import { extraireVuesLibrairie, personnaliserAccueilLibrairie } from "@/lib/theme-import-clone";
import { PREFIXE, RE_ADRESSE, ajouterEmplacements, poserVisuels, remplacerTextes, resoudreAdresses, texteAcceptable, textesDuDesign } from "@/lib/visuels-ia/design";
import { affichage, ficheDeBase, lireFiche, lireVerdict, prochainEssai, tachesDeLaBoutique, tirage } from "@/lib/visuels-ia/regles";
import { PLAFOND_UNITES, UNITES, dimensions } from "@/lib/ia/cloudflare-regles";

const ctx = (e: (typeof MANIFESTE_LIBRAIRIE)[number]) => ({ tenantId: "cmtest1", couleurs: e.couleurs, univers: ["Freins", "Moteur", "Pneus"] });

test("les designs : aucune photo ni produit d'exemple, au moins un emplacement d'image", () => {
  for (const e of MANIFESTE_LIBRAIRIE) {
    const vues = extraireVuesLibrairie({ htmlBrut: lireTemplate(e.fichier)!, slug: "essai" })!;
    const accueil = personnaliserAccueilLibrairie(vues.home, { nom: "Moto Plus", accroche: "Pièces", description: "Pièces de moto" }, !!e.accueilComplet);
    const home = poserVisuels(ajouterEmplacements(accueil, ctx(e)), ctx(e));
    for (const [nom, html] of Object.entries({ home, boutique: poserVisuels(vues.boutique, ctx(e)), produit: poserVisuels(vues.produit, ctx(e)), avant: poserVisuels(vues.chromeAvant, ctx(e)), apres: poserVisuels(vues.chromeApres, ctx(e)) })) {
      assert.ok(!/unsplash|<img[^>]+src="https?:/i.test(html), `${e.fichier} ${nom} : photo d'exemple`);
      const grille = html.match(/id="(homeGrid|plpGrid)"[\s\S]{0,400}/)?.[0] ?? "";
      assert.ok(!/FCFA/.test(grille), `${e.fichier} ${nom} : produit d'exemple`);
    }
    // Thème des boutiques digitales : catalogue direct, sans bannière.
    if (!e.digital) assert.ok(home.includes(`${PREFIXE}cmtest1/banniere`), `${e.fichier} : bannière absente`);
    assert.match(home, /<h1[^>]*>[\s\S]*Moto Plus/, e.fichier);
    for (const m of home.matchAll(RE_ADRESSE)) assert.match(m[2], /^(banniere|apropos|univers-[1-4]|galerie-[1-3]|produit-[1-5])$/, `${e.fichier} ${m[2]}`);
    if (e.accueilComplet && home.includes("univers-1")) assert.ok(!home.includes("univers-4"), `${e.fichier} : rayon sans univers`);
  }
});

test("une image du marchand n'est jamais remplacée ; poser deux fois ne change rien", () => {
  const c = ctx(MANIFESTE_LIBRAIRIE[0]);
  const une = poserVisuels('<section><h1>A</h1><img src="https://images.unsplash.com/x"></section>', c);
  assert.equal(poserVisuels(une, c), une);
});

test("textes : seuls les originaux changent, rien d'inventé", () => {
  const html = "<section><h3>Femme</h3><p>Texte du marchand</p></section>";
  assert.deepEqual(textesDuDesign([html]), ["Femme", "Texte du marchand"]);
  assert.equal(remplacerTextes(html, { Femme: "Freins", constructor: "x" }), "<section><h3>Freins</h3><p>Texte du marchand</p></section>");
  // Le logo et le copyright sont nommés ailleurs (lib/liens-design.ts) : jamais confiés à l'IA.
  assert.deepEqual(textesDuDesign(['<div class="logo">CIRC<span>UIT</span></div><footer><span>© 2026 CIRCUIT</span><p>Pièces</p></footer>']), ["Pièces"]);
  assert.ok(texteAcceptable("Choisissez votre taille", "Choisissez votre modèle"));
  for (const t of ["-30 % cette semaine", "Garanti 2 ans", "<b>x</b>", "", 12, "Livré en 24 heures"]) assert.ok(!texteAcceptable("Choisissez votre taille", t), String(t));
});

test("fiche : une réponse absurde de l'IA donne une fiche vide utilisable", () => {
  for (const x of [null, "texte", { univers: "non" }, { galerie: [1, 2] }]) assert.ok(lireFiche(x));
  const f = lireFiche({ activite: "<b>savons</b>", univers: [{ titre: "Corps", description: "body soap" }, { titre: "", description: "x" }] });
  assert.equal(f.univers.length, 1);
  assert.ok(!/[<>]/.test(f.activite));
});

test("14 images au plus, consignes propres à la boutique, sans métier codé", () => {
  const f = lireFiche({ activite: "kora", activiteEn: "handmade kora", univers: [1, 2, 3, 4, 5, 6].map((i) => ({ titre: `U${i}`, description: `d${i}` })) });
  const produits = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, nom: `Kora ${i}` }));
  const a = tachesDeLaBoutique(f, { tenantId: "a", nom: "A", produits }), b = tachesDeLaBoutique(f, { tenantId: "b7", nom: "B", produits });
  assert.equal(a.length, 14);
  assert.equal(new Set(a.map((t) => t.cle)).size, 14);
  assert.ok(a.every((t) => t.consigne.includes("No text")));
  assert.notDeepEqual(a.map((t) => t.consigne), b.map((t) => t.consigne));
  assert.ok(tachesDeLaBoutique(ficheDeBase({ categorie: "Autre" }), { tenantId: "c", nom: "C", produits: [] }).length >= 5);
  assert.equal(tirage(["x", "y"], "g"), tirage(["x", "y"], "g"));
});

test("file : verdict, reprise le lendemain après la recharge, dimensions et quota", () => {
  assert.equal(lireVerdict("YES."), true); assert.equal(lireVerdict("Non, c'est un luth"), false); assert.equal(lireVerdict("???"), null);
  assert.equal(prochainEssai("lendemain", new Date("2026-11-30T13:00:00Z")).toISOString(), "2026-12-01T00:05:00.000Z");
  assert.deepEqual(dimensions(1344, 768), { largeur: 1344, hauteur: 768 });
  assert.deepEqual(dimensions(4000, 4000), { largeur: 1344, hauteur: 1344 });
  assert.deepEqual(dimensions(NaN, -3), { largeur: 1024, hauteur: 1024 });
  assert.ok(PLAFOND_UNITES + 2 * UNITES["flux-1-schnell"] <= 10_000);
});

test("modèles sans réponse : le design garde ses images de base", () => {
  const c = ctx(MANIFESTE_LIBRAIRIE[0]), maintenant = new Date("2026-11-30T12:00:00Z");
  const html = poserVisuels('<section><h1>A</h1><img src="https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=900"></section>', c);
  assert.match(resoudreAdresses(html, "cmtest1", { banniere: { base: true } }), /images\.unsplash\.com\/photo-1523381210434-271e8be1f52b\?/);
  assert.match(resoudreAdresses(html, "cmtest1", { banniere: { url: "https://b.test/i.jpg" } }), /src="https:\/\/b\.test\/i\.jpg"/);
  assert.equal(resoudreAdresses(html, "cmtest1", {}), html); // en cours : fond servi par la route
  assert.equal(resoudreAdresses(html, "autre", { banniere: { url: "https://b.test/i.jpg" } }), html);
  const v = { statut: "attente", url: null, essais: 0, createdAt: new Date("2026-11-30T11:55:00Z"), prochainEssaiAt: maintenant };
  assert.equal(affichage(v, true, maintenant), "fond");
  assert.equal(affichage(v, false, maintenant), "base"); // moteur non configuré
  assert.equal(affichage({ ...v, statut: "echec" }, true, maintenant), "base");
  assert.equal(affichage({ ...v, prochainEssaiAt: new Date("2026-12-01T00:05:00Z") }, true, maintenant), "base"); // quota épuisé
  assert.equal(affichage({ ...v, createdAt: new Date("2026-11-30T11:00:00Z") }, true, maintenant), "base"); // trop long
  assert.equal(affichage(null, true, maintenant), "base");
  assert.equal(affichage({ ...v, statut: "pret", url: "u" }, false, maintenant), "image");
});

test("designs sans photo : l'illustration d'origine reste sous l'image et réapparaît en cas d'échec", () => {
  for (const e of MANIFESTE_LIBRAIRIE.filter((x) => !x.accueilComplet)) {
    const vues = extraireVuesLibrairie({ htmlBrut: lireTemplate(e.fichier)!, slug: "essai" })!;
    const accueil = personnaliserAccueilLibrairie(vues.home, { nom: "X", accroche: "Y", description: "Z" });
    const pose = ajouterEmplacements(accueil, ctx(e));
    const echec = resoudreAdresses(pose, "cmtest1", Object.fromEntries(["banniere", "apropos", "univers-1", "univers-2", "univers-3", "galerie-1", "galerie-2", "galerie-3"].map((k) => [k, { base: true }])));
    assert.ok(!echec.includes(PREFIXE), e.fichier);
    assert.equal((echec.match(/<svg/g) ?? []).length, (accueil.match(/<svg/g) ?? []).length, `${e.fichier} : illustration perdue`);
  }
});
