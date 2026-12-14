// Le modèle proposé à une boutique digitale ne parle ni de meubles, ni d'appareils, ni de tailles, ni de livraison.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "node-html-parser";
import { adapterDocument } from "@/lib/liens-design";
import { choisir4Themes, designsPour, DESIGN_DIGITAL } from "@/lib/axso-design-manifest";

test("une boutique digitale n'a qu'un thème, jamais proposé à une boutique physique", () => {
  for (const vente of ["formations", "livres", "mode", "téléphones"]) {
    assert.deepEqual(choisir4Themes(vente, "volt-site.html", true), [DESIGN_DIGITAL]);
    assert.ok(!choisir4Themes(vente).includes(DESIGN_DIGITAL));
  }
  assert.deepEqual(designsPour(true).map((e) => e.fichier), [DESIGN_DIGITAL]);
  assert.ok(!designsPour(false).some((e) => e.fichier === DESIGN_DIGITAL));
});

test("modèles d'une boutique digitale : aucun texte d'objet", () => {
  for (const f of choisir4Themes("formations", undefined, true)) {
    const racine = parse(adapterDocument(readFileSync(`Templates/${f}`, "utf8"), true));
    racine.querySelectorAll("script, style, title").forEach((e) => e.remove());
    const trouve = racine.text.match(/.{0,40}(meuble|vêtement|\btaille|garde-robe|smartphone à|compatibilité|livraison|(au|ton|votre) panier).{0,40}/i);
    assert.equal(trouve?.[0], undefined, `${f} : ${trouve?.[0]}`);
  }
});
