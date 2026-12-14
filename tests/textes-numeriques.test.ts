// Les 4 modèles proposés à une boutique digitale ne parlent ni de meubles, ni d'appareils, ni de tailles, ni de livraison.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "node-html-parser";
import { adapterDocument } from "@/lib/liens-design";
import { choisir4Themes } from "@/lib/axso-design-manifest";

test("modèles d'une boutique digitale : aucun texte d'objet", () => {
  for (const f of choisir4Themes("formations", undefined, true)) {
    const racine = parse(adapterDocument(readFileSync(`Templates/${f}`, "utf8"), true));
    racine.querySelectorAll("script, style, title").forEach((e) => e.remove());
    const trouve = racine.text.match(/.{0,40}(meuble|vêtement|\btaille|garde-robe|smartphone à|compatibilité|livraison|(au|ton|votre) panier).{0,40}/i);
    assert.equal(trouve?.[0], undefined, `${f} : ${trouve?.[0]}`);
  }
});
