// Moyens de paiement selon le pays : réglages par défaut, jamais aucun moyen, commande réservée aux pays
// où la boutique livre (Ma boutique → Livraison), ancienne case « hors pays » reprise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lireReglagesPaiement, moyensPhysique } from "@/lib/paiement-pays";
import { paysLivres, livreDans, optionsPaysLivres } from "@/lib/livraison-reglages";
import { operateurCameroun, telCameroun } from "@/lib/wallet";
import { deviseAbonnement } from "@/lib/abonnement-paiement";

test("réglages par défaut et jamais aucun moyen", () => {
  assert.deepEqual(lireReglagesPaiement(null), { livraison: true, whatsapp: true, enLigne: false });
  assert.equal(lireReglagesPaiement({ livraison: false, whatsapp: false }).livraison, true);
  assert.equal(lireReglagesPaiement({ livraison: false, whatsapp: true }).livraison, false);
});

test("commande réservée aux pays où la boutique livre", () => {
  const r = lireReglagesPaiement({ enLigne: true });
  // Jamais réglé : le pays de la boutique seulement (nom ou code).
  const defaut = paysLivres({ pays: "Cameroun" });
  assert.deepEqual(defaut, ["CM"]);
  assert.deepEqual(moyensPhysique(r, { paysClient: "CM", paysBoutique: "CM", paysLivres: defaut }), { livraison: true, whatsapp: true, enLigne: true });
  assert.deepEqual(moyensPhysique(r, { paysClient: "GA", paysBoutique: "CM", paysLivres: defaut }), { livraison: false, whatsapp: false, enLigne: false });
  // Ancienne case « Paiement à la livraison hors de votre pays » cochée : tous les pays.
  assert.equal(paysLivres({ pays: "CM", parametresPaiement: { livraisonHorsPays: true } }), "tous");
  // Liste réglée : prioritaire sur l'ancienne case ; codes nettoyés.
  const liste = paysLivres({ pays: "CM", parametresPaiement: { livraisonHorsPays: true }, parametresLivraison: { paysLivres: ["cm", "GA", "XX", "GA"] } });
  assert.deepEqual(liste, ["CM", "GA"]);
  assert.ok(livreDans(liste, "Gabon") && !livreDans(liste, "SN"));
  assert.deepEqual(optionsPaysLivres(liste).map((p) => p.code).sort(), ["CM", "GA"]);
  assert.equal(moyensPhysique(r, { paysClient: "GA", paysBoutique: "CM", paysLivres: liste }).livraison, true);
});

test("opérateur camerounais et devise d'abonnement", () => {
  assert.equal(operateurCameroun(telCameroun("677 12 34 56")), "mtn");
  assert.equal(operateurCameroun(telCameroun("+237 652123456")), "mtn");
  assert.equal(operateurCameroun(telCameroun("699123456")), "orange");
  assert.equal(operateurCameroun(telCameroun("656123456")), "orange");
  assert.equal(operateurCameroun(telCameroun("681234567")), null); // préfixe incertain : versement à la main
  assert.equal(operateurCameroun(telCameroun("+221 77 123 45 67")), null);
  assert.equal(deviseAbonnement("XOF"), "XOF");
  assert.equal(deviseAbonnement("NGN"), "XAF");
});
