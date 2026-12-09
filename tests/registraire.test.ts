import assert from "node:assert/strict";
import test from "node:test";
import { enXaf, racineDomaine } from "../lib/registraire";

test("racineDomaine nettoie la saisie du marchand", () => {
  assert.equal(racineDomaine("Ma Boutique.com"), "maboutique");
  assert.equal(racineDomaine("https://www.épices-kribi.shop/"), "epices-kribi");
  assert.equal(racineDomaine("a"), null);
});

test("enXaf arrondit le prix du registraire à la centaine supérieure, sans marge", () => {
  const taux = { USD: 1 / 600 }; // 1 FCFA = 1/600 USD
  assert.equal(enXaf(10.99, taux), 6600);
});
