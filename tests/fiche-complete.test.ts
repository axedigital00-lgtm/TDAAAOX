// Fiche complète (lib/fiche-complete.ts) : contenus nettoyés, images réparties sans doublon, au plus
// 3 images IA, badges réels, rien d'inventé quand le modèle de langue déborde.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquerComposition, badgesReassurance, cleDepuisAdresse, adresseImageFiche, cleImage, IMAGES_IA_MAX, lireCleImage, lireJson, nettoyerBlocs, repartirImages } from "@/lib/fiche-complete";
import { sectionRemplie, sectionsFiche } from "@/lib/fiche-produit";

const brut = {
  pointsForts: { items: [{ icone: "✨", titre: "Douceur", texte: "Peau douce." }] },
  probleme: { items: [1, 2, 3].map((i) => ({ titre: `P${i}`, texte: "…", illustration: `scene ${i}` })) },
  cible: { items: [1, 2, 3].map((i) => ({ titre: `C${i}`, texte: "…" })) },
  mecanisme: { titre: "Comment ça marche", texte: "Il hydrate.", illustration: "hands applying balm" },
  programme: { items: [{ titre: "Module 1", contenu: "x" }] }, // pas de cette famille : ignoré
  comparatif: { headers: ["", "Baume", "Ordinaire"], rows: [{ cells: ["Texture", "✓ légère", "✗ grasse"] }] },
  faq: { items: [{ question: "Pour qui ?", reponse: "Adultes." }, { question: "", reponse: "vide" }] },
  rappel: { texte: "Commandez le vôtre." },
};

test("nettoyerBlocs : seulement les blocs de la famille, éléments vides retirés", () => {
  const c = nettoyerBlocs(brut, "beaute_sante");
  assert.equal(c.programme, undefined);
  assert.equal(c.faq.items.length, 1);
  assert.equal(c.comparatif.rows.length, 1);
  assert.equal(nettoyerBlocs({ comparatif: { headers: ["a"], rows: [] } }, "beaute_sante").comparatif, undefined);
});

test("repartirImages : chaque photo une fois, puis des images IA par bloc entier (jamais une carte nue parmi des illustrées), déjà générées réutilisées", () => {
  const c = nettoyerBlocs(brut, "beaute_sante");
  const aGenerer = repartirImages(c, ["https://x/principale.jpg", "https://x/2.jpg"]);
  assert.equal(c.mecanisme.image, "https://x/2.jpg"); // photo secondaire d'abord
  assert.equal(c.probleme.items[0].image, "https://x/principale.jpg");
  assert.ok(aGenerer.length <= IMAGES_IA_MAX);
  assert.deepEqual(aGenerer.map((e) => `${e.bloc}:${e.index}`), ["probleme:1", "probleme:2"]);
  const c2 = nettoyerBlocs(brut, "beaute_sante");
  const a2 = repartirImages(c2, [], { "mecanisme:x": "https://ia/1.png" });
  assert.equal(c2.mecanisme.image, "https://ia/1.png");
  assert.equal(a2[0].bloc, "probleme");
});

test("Clés et adresses d'images de fiche", () => {
  const cle = cleImage("p1", { bloc: "probleme", index: 2 });
  assert.deepEqual(lireCleImage(cle), { produitId: "p1", bloc: "probleme", index: 2 });
  assert.deepEqual(lireCleImage(cleImage("p1", { bloc: "mecanisme", index: null })), { produitId: "p1", bloc: "mecanisme", index: null });
  const segment = adresseImageFiche("t1", cle).split("/").pop()!;
  assert.equal(cleDepuisAdresse(segment), cle);
  assert.equal(cleDepuisAdresse("banniere"), null);
});

test("badgesReassurance : vrais moyens de paiement, puis délais du marchand", () => {
  const physique = badgesReassurance({ numerique: false, parametresPaiement: { livraison: true, enLigne: true }, pays: "CM", reassurance: ["Livré en 24 h à Douala"] });
  assert.deepEqual(physique.map((b) => b.texte), ["Paiement à la livraison", "Paiement MTN Mobile Money", "Livré en 24 h à Douala"]);
  const numerique = badgesReassurance({ numerique: true, parametresPaiement: {}, pays: "CM" });
  assert.equal(numerique[0].texte, "Accès immédiat après paiement");
  const seul = badgesReassurance({ numerique: false, parametresPaiement: { livraison: true }, pays: "SN" });
  assert.ok(seul.length >= 2 && !seul.some((b) => /Mobile Money/.test(b.texte)));
});

test("appliquerComposition : accroche, bénéfices, badges, blocs ; guide des tailles masqué sans mesures", () => {
  const contenus = nettoyerBlocs(brut, "mode");
  const pp = appliquerComposition(null, { famille: "mode", contenus, accroche: "Le confort au quotidien.", benefices: ["A", "B", "C", "D"], badges: [{ icone: "💵", texte: "Paiement à la livraison" }], infos: { tailles: "" } });
  const s = sectionsFiche(pp);
  const info = s.find((x) => x.type === "info")!;
  assert.equal(info.config.accroche, "Le confort au quotidien.");
  assert.equal(info.config.benefices.length, 3);
  assert.equal(s.find((x) => x.type === "trust")!.config.items[0].texte, "Paiement à la livraison");
  assert.equal(s.find((x) => x.config?.modele === "guideTailles")!.actif, false);
  assert.equal(sectionRemplie(s.find((x) => x.config?.modele === "comparatif")!), true);
  assert.ok(!JSON.stringify(pp).includes("illustration"));
});

test("lireJson : premier objet complet, même suivi de texte ou d'accolades dans les chaînes", () => {
  assert.deepEqual(lireJson('Voici :\n{"a": "x } y", "b": {"c": 1}}\n{"autre": 2} fin'), { a: "x } y", b: { c: 1 } });
  assert.throws(() => lireJson('{"a": 1'), /incomplète/);
});

test("appliquerComposition : les sections de contenu d'avant (thème) sont remplacées, médias et avis gardés", () => {
  const avant = { sections: [
    { id: "gallery", type: "gallery", actif: true, config: {} },
    { id: "features_health", type: "features", actif: true, config: { items: [{ titre: "Cliniquement testé", texte: "Certifié ISO" }] } },
    { id: "ingredients_health", type: "ingredients", actif: true, config: { texte: "Formule éprouvée" } },
    { id: "video-1", type: "video", actif: true, config: { videoUrl: "https://x/v.mp4" } },
    { id: "testimonials", type: "testimonials", actif: true, config: { items: [{ nom: "Awa", texte: "Super" }] } },
    { id: "description", type: "description", actif: true, config: {} },
  ] } as any;
  const pp = appliquerComposition(avant, { famille: "beaute_sante", contenus: nettoyerBlocs(brut, "beaute_sante"), badges: [] });
  const ids = sectionsFiche(pp).map((s) => s.id);
  assert.ok(!ids.includes("features_health") && !ids.includes("ingredients_health"));
  assert.ok(ids.includes("video-1") && ids.includes("testimonials") && ids.includes("gallery"));
  assert.ok(!JSON.stringify(pp).includes("ISO"));
});
