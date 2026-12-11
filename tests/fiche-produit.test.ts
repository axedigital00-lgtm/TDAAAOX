// Fiche produit — le bouton « Commander via WhatsApp » est une option à activer (désactivée par défaut),
// réglable à la main comme par Stella (modifier_fiche_produit → appliquerActionFiche).
import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquerActionFiche, blocsDeLaFamille, commandeExpressSurFiche, elementsRemplis, resumerFiche, sectionRemplie, sectionsFiche, SECTIONS_FICHE, whatsappFicheActif } from "@/lib/fiche-produit";
import { pourcentageRemise } from "@/lib/utils";

test("Commander via WhatsApp : désactivé par défaut, activable par « configurer »", () => {
  const qte = (pp: any) => sectionsFiche(pp).find((s) => s.type === "quantity")!;
  assert.notEqual(qte(null).config.commanderWhatsApp, true); // fiche par défaut : pas de bouton
  const { pp } = appliquerActionFiche(null, { action: "configurer", section: "quantity", config: { commanderWhatsApp: true } });
  assert.equal(qte(pp).config.commanderWhatsApp, true);
});

test("Commander via WhatsApp : les boutiques d'avant le 24/10/2026 gardent leur bouton", () => {
  const ancienne = "2026-09-01T00:00:00Z", nouvelle = "2026-11-01T00:00:00Z";
  assert.equal(whatsappFicheActif({}, ancienne), true);                        // affiché jusqu'ici : gardé
  assert.equal(whatsappFicheActif({ afficherWhatsApp: false }, ancienne), false); // l'avait éteint : reste éteint
  assert.equal(whatsappFicheActif({ commanderWhatsApp: false }, ancienne), false); // éteint avec la nouvelle option
  assert.equal(whatsappFicheActif({}, nouvelle), false);                        // nouvelle boutique : désactivé par défaut
  assert.equal(whatsappFicheActif({ commanderWhatsApp: true }, nouvelle), true);
  assert.equal(whatsappFicheActif({}, null), false);
});

test("Variantes et badges de confiance masquables", () => {
  for (const type of ["variants", "trust"]) {
    const { pp } = appliquerActionFiche(null, { action: "masquer", section: type });
    assert.equal(sectionsFiche(pp).find((s) => s.type === type)!.actif, false);
  }
});

test("D1 : « Quantité & achat » masquable seulement si la Commande express (bouton fixe) prend le relais", () => {
  const qte = (pp: any) => sectionsFiche(pp).find((s) => s.type === "quantity")!;
  assert.throws(() => appliquerActionFiche(null, { action: "masquer", section: "quantity" }), /ne peut être masquée que si/);
  assert.throws(() => appliquerActionFiche(null, { action: "masquer", section: "quantity" }, { autreMoyenCommande: false }), /Commande express/);
  const { pp } = appliquerActionFiche(null, { action: "masquer", section: "quantity" }, { autreMoyenCommande: true });
  assert.equal(qte(pp).actif, false);
  assert.equal(qte(appliquerActionFiche(pp, { action: "afficher", section: "quantity" }).pp).actif, true); // réafficher : toujours permis
  // Autre moyen = Releasit COD active ET son bouton fixe affiché.
  assert.equal(commandeExpressSurFiche({ actif: true, boutonCollant: true }), true);
  assert.equal(commandeExpressSurFiche({ actif: true, boutonCollant: false }), false);
  assert.equal(commandeExpressSurFiche({ actif: false, boutonCollant: true }), false);
  assert.equal(commandeExpressSurFiche(null), false);
});

test("Sections de contenu : ajoutables et répétables, vides par défaut (pas de faux contenu publié)", () => {
  let pp: any = null;
  for (const type of ["richtext", "imageTexte", "multiligne", "multicolonne", "reductible"]) {
    for (let i = 0; i < 2; i++) pp = appliquerActionFiche(pp, { action: "ajouter", type }).pp;
    const ajoutees = sectionsFiche(pp).filter((s) => s.type === type);
    assert.equal(ajoutees.length, 2, type);
    assert.notEqual(ajoutees[0].id, ajoutees[1].id);
    assert.equal(sectionRemplie(ajoutees[0]), false, `${type} vide par défaut`);
    assert.ok(!JSON.stringify(SECTIONS_FICHE[type].defaut()).includes("Votre texte ici"));
  }
  const img = sectionsFiche(pp).find((s) => s.type === "imageTexte")!;
  assert.equal(img.config.hauteur, "adapter");
  assert.equal(img.config.largeur, "moyen");
  // Stella passe la même config que le panneau.
  const { pp: p2, id } = appliquerActionFiche(null, { action: "ajouter", type: "multicolonne", config: { colonnes: 4, carrousel: true, items: [{ image: "https://x/a.jpg", titre: "", texte: "" }] } });
  const mc = sectionsFiche(p2).find((s) => s.id === id)!;
  assert.equal(mc.config.colonnes, 4);
  assert.equal(sectionRemplie(mc), true);
});

test("A11 : section non remplie détectée (vide ou texte d'exemple)", () => {
  const r = (type: string, config: Record<string, any>) => sectionRemplie({ type, config });
  assert.equal(r("richtext", { titre: "Notre engagement", texte: "Votre texte ici." }), false); // ancien défaut enregistré
  assert.equal(r("richtext", { titre: "Notre engagement", texte: "  " }), false);
  assert.equal(r("richtext", { titre: "", texte: "Livré en 48 h." }), true);
  assert.equal(r("richtext", { image: "https://x/a.jpg" }), true);
  assert.equal(r("imageTexte", { titre: "Titre seul" }), false);
  assert.equal(r("imageTexte", { image: "https://x/a.jpg" }), true);
  assert.equal(r("multiligne", { items: [{ image: "", titre: "", texte: "" }] }), false);
  assert.equal(r("multiligne", { items: [{ titre: "Semaine 1" }] }), true);
  assert.equal(r("reductible", { items: [{ titre: "Comment l'utiliser ?", contenu: "" }] }), false);
  assert.equal(r("reductible", { items: [{ titre: "Comment l'utiliser ?", contenu: "Matin et soir." }] }), true);
  assert.equal(r("video", {}), true); // sections sans contenu saisi (vidéo, base…) : gérées ailleurs
});

test("Règle E : aucune section ajoutable n'a de faux contenu par défaut, anciens exemples ignorés", () => {
  for (const type of ["features", "howto", "banner", "faq", "specs", "ingredients", "testimonials", "guarantee", "bundle", "comparison", "richtext", "imageTexte", "multiligne", "multicolonne", "reductible"])
    assert.equal(sectionRemplie({ type, config: SECTIONS_FICHE[type].defaut() }), false, `${type} vide à l'ajout`);
  const r = (type: string, config: Record<string, any>) => sectionRemplie({ type, config });
  // Anciennes valeurs par défaut encore enregistrées dans des boutiques : masquées.
  assert.equal(r("features", { items: [{ icone: "✓", titre: "Avantage 1", texte: "Description" }, { titre: "Titre", texte: "" }] }), false);
  assert.equal(r("howto", { steps: [{ num: "01", titre: "Étape 1", texte: "Description de l'étape ici.", image: "" }, { titre: "Nouvelle étape" }] }), false);
  assert.equal(r("faq", { items: [{ question: "Comment utiliser ce produit ?", reponse: "Répondez ici." }, { question: "Question ?", reponse: "Réponse ici." }] }), false);
  assert.equal(r("banner", { titre: "Offre spéciale", texte: "", imageUrl: "", ctaTexte: "Profiter maintenant" }), false);
  assert.equal(r("bundle", { items: [{ nom: "Produit complémentaire 1" }, { nom: "Produit" }] }), false);
  assert.equal(r("comparison", { rows: [{ cells: ["Caractéristique 1", "", ""] }] }), false);
  assert.equal(r("specs", { rows: [{ cle: "Matière", valeur: "" }] }), false);
  assert.equal(r("ingredients", { items: [{ nom: "Ingrédient 1", desc: "" }] }), false);
  // Contenu réel : affiché, et seuls les éléments remplis sont gardés.
  assert.equal(r("features", { items: [{ titre: "Hydrate", texte: "" }] }), true);
  assert.equal(r("banner", { imageUrl: "https://x/b.jpg" }), true);
  assert.equal(r("testimonials", { items: [{ nom: "Awa", note: 5, texte: "", photo: "https://x/capture.jpg" }] }), true);
  assert.deepEqual(elementsRemplis("specs", { rows: [{ cle: "Matière", valeur: "Coton" }, { cle: "Poids", valeur: "" }] }), [{ cle: "Matière", valeur: "Coton" }]);
  assert.equal(elementsRemplis("faq", { items: [{ question: "Livraison ?", reponse: "48 h" }, { question: "Question ?", reponse: "Réponse ici." }] }).length, 1);
  assert.equal(r("richtext", { titre: "Titre seul", texte: "" }), false); // un titre seul ne suffit pas (choix assumé)
});

test("C3 : pourcentage de remise (prix barré)", () => {
  assert.equal(pourcentageRemise(7500, 10000), 25);
  assert.equal(pourcentageRemise(6667, 10000), 33);
  assert.equal(pourcentageRemise(10000, 10000), 0); // pas de remise : pas de badge
  assert.equal(pourcentageRemise(12000, 10000), 0); // variante plus chère que le prix barré : pas de badge
  assert.equal(pourcentageRemise(5000, 0), 0);
});

test("C6 : page longue composée dans l'ordre, après la description, sans doublon ni contenu inventé", () => {
  const { pp } = appliquerActionFiche(null, { action: "page_longue", contenus: {
    probleme: { items: [{ titre: "Jambes lourdes", texte: "En fin de journée.", image: "https://x/1.jpg" }] },
    modeEmploi: { steps: [{ num: "01", titre: "Appliquer", texte: "Masser 2 minutes." }] },
  } });
  const s = sectionsFiche(pp);
  const i = s.findIndex((x) => x.type === "description");
  const corps = blocsDeLaFamille().filter((b) => b.cle !== "rappel");
  assert.deepEqual(s.slice(i + 1, i + 1 + corps.length).map((x) => x.config.modele), corps.map((b) => b.cle));
  // Rappel final juste avant « Produits similaires ».
  assert.equal(s[s.findIndex((x) => x.type === "similar") - 1].config.modele, "rappel");
  const bloc = (cle: string) => s.find((x) => x.config.modele === cle)!;
  assert.equal(sectionRemplie(bloc("probleme")), true);
  assert.equal(sectionRemplie(bloc("modeEmploi")), true);
  // Blocs non fournis : un titre, aucun texte inventé, donc non affichés (à remplir).
  for (const cle of ["cible", "mecanisme", "formule", "faq", "garantie", "comparatif"]) assert.equal(sectionRemplie(bloc(cle)), false, cle);
  assert.match(resumerFiche(pp), /à remplir/);
  // Rappel « Commander » prévu sur le mécanisme.
  assert.equal(bloc("mecanisme").config.boutonCommander, true);
  // Second appel : mise à jour des mêmes blocs, jamais de doublon (FAQ et mode d'emploi sont uniques).
  const { pp: pp2 } = appliquerActionFiche(pp, { action: "page_longue", contenus: { faq: { items: [{ question: "Pour qui ?", reponse: "Adultes." }] } } });
  const s2 = sectionsFiche(pp2);
  assert.equal(s2.length, s.length);
  assert.equal(s2.filter((x) => x.type === "faq").length, 1);
  assert.equal(sectionRemplie(s2.find((x) => x.config.modele === "faq")!), true);
  assert.equal(sectionRemplie(s2.find((x) => x.config.modele === "probleme")!), true); // contenu précédent gardé
  assert.throws(() => appliquerActionFiche(null, { action: "page_longue", contenus: { temoignages: {} } }), /Bloc\(s\) inconnu/);
});

test("C8 : JSON-LD Product avec offre, note et avis réels uniquement", async () => {
  const { donneesProduit } = await import("@/lib/seo-boutique");
  const t = { slug: "demo", nomBoutique: "Démo", devise: "XAF" };
  const base = { id: "p1", nom: "Baume", description: "Un **baume**.", images: ["https://x/1.jpg", "/a.jpg"], prix: 9000, stock: 3, type: "physique" };
  const [p] = donneesProduit(t, { ...base, avis: [
    { note: 5, titre: "Top", commentaire: "Très efficace.", auteur: "Awa", date: "2026-12-01T10:00:00Z" },
    { note: 4, commentaire: null, auteur: "Ali" },
  ] }) as any[];
  assert.equal(p.offers.price, 9000);
  assert.equal(p.offers.priceCurrency, "XAF");
  assert.equal(p.offers.availability, "https://schema.org/InStock");
  assert.equal(p.image.length, 2);
  assert.deepEqual(p.aggregateRating, { "@type": "AggregateRating", ratingValue: 4.5, reviewCount: 2, bestRating: 5, worstRating: 1 });
  assert.equal(p.review.length, 1); // seuls les avis rédigés
  assert.equal(p.review[0].author.name, "Awa");
  assert.equal(p.review[0].datePublished, "2026-12-01");
  // Sans avis : ni note ni avis (jamais de note inventée).
  const [q] = donneesProduit(t, { ...base, stock: 0, avis: [] }) as any[];
  assert.equal(q.aggregateRating, undefined);
  assert.equal(q.review, undefined);
  assert.equal(q.offers.availability, "https://schema.org/OutOfStock");
});

test("Texte enrichi : puces, gras, titres, liens sûrs, jamais de HTML injecté", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { TexteRiche, lienSur, texteBrut } = await import("@/components/storefront/TexteRiche");
  const html = renderToStaticMarkup(React.createElement(TexteRiche, { texte: "## Bienfaits\n- **Hydrate** la peau\n- Apaise\n\n<script>x</script> [site](https://a.b) [mal](javascript:alert(1))" }));
  assert.match(html, /<h4[^>]*>Bienfaits<\/h4>/);
  assert.match(html, /<ul[^>]*><li><strong>Hydrate<\/strong> la peau<\/li><li>Apaise<\/li><\/ul>/);
  assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
  assert.match(html, /<a href="https:\/\/a.b"/);
  assert.ok(!html.includes("javascript:alert(1)\""));
  assert.equal(lienSur("javascript:alert(1)"), "");
  assert.equal(lienSur("//evil.com"), "");
  assert.equal(lienSur("/produits"), "/produits");
  assert.equal(texteBrut("## Titre\n- **gras** et [lien](https://x)"), "Titre\ngras et lien");
});

test("Fiche complète : blocs selon la famille, ceux d'une autre famille retirés à la recomposition", () => {
  const cles = (f?: Parameters<typeof blocsDeLaFamille>[0]) => blocsDeLaFamille(f).map((b) => b.cle);
  assert.ok(cles("beaute_sante").includes("chronologie") && cles("beaute_sante").includes("formule"));
  assert.ok(!cles("electronique").includes("chronologie") && cles("electronique").includes("caracteristiques"));
  assert.ok(cles("mode").includes("matiere") && cles("mode").includes("guideTailles") && !cles("mode").includes("formule"));
  assert.ok(cles("numerique").includes("programme") && cles("numerique").includes("apprendre") && !cles("numerique").includes("modeEmploi"));
  const { pp } = appliquerActionFiche(null, { action: "page_longue", famille: "beaute_sante", contenus: { chronologie: { items: [{ titre: "Jour 1", texte: "Peau douce." }] } } });
  const { pp: pp2 } = appliquerActionFiche(pp, { action: "page_longue", famille: "electronique" });
  const modeles = sectionsFiche(pp2).map((s) => s.config?.modele).filter(Boolean);
  assert.ok(!modeles.includes("chronologie") && modeles.includes("caracteristiques"));
  assert.throws(() => appliquerActionFiche(null, { action: "page_longue", famille: "jouets" as any }), /Famille inconnue/);
});
