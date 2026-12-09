// Paiement en ligne (Mobile Money) des produits physiques : réglage enLigne, moyens par pays (écran
// Paramètres et Stella), toujours au moins un moyen actif, majoration en ligne de +10 % figée sur la commande.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lireReglagesPaiement, moyensDisponibles, moyensPhysique, operateursEnLigne, validerReglagesPaiement } from "@/lib/paiement-pays";
import { MAJORATION_EN_LIGNE, partVendeur, prixEnLigne, tauxCommande } from "@/lib/pricing";
import { estSensible } from "@/lib/axia/confirmation";
import { outilAutorise } from "@/lib/axia/droits";
import { TOUT_ECRITURE } from "@/lib/permissions";

test("enLigne : désactivé par défaut, compte comme moyen actif", () => {
  assert.equal(lireReglagesPaiement(null).enLigne, false);
  assert.deepEqual(lireReglagesPaiement({ livraison: false, whatsapp: false, enLigne: true }), { livraison: false, whatsapp: false, livraisonHorsPays: false, enLigne: true });
  assert.equal(lireReglagesPaiement({ livraison: false, whatsapp: false, enLigne: false }).livraison, true);
});

test("moyens disponibles par pays : MTN au Cameroun, rien d'autre tant que non branché", () => {
  assert.deepEqual(operateursEnLigne("CM"), ["MTN Mobile Money"]);
  assert.deepEqual(operateursEnLigne("Cameroun"), ["MTN Mobile Money"]); // anciennes boutiques : pays en toutes lettres
  assert.deepEqual(operateursEnLigne("SN"), []); // Orange Money, Wave : prévus, pas encore branchés
  assert.deepEqual(operateursEnLigne(null), []);
  const cm = moyensDisponibles("CM");
  assert.deepEqual(cm.map((m) => m.cle), ["livraison", "whatsapp", "enLigne"]);
  assert.ok(cm.every((m) => m.disponible && m.explication.length > 20));
  assert.match(cm[2].explication, /MTN Mobile Money/);
  assert.match(cm[2].explication, /\+10 %/);
  const sn = moyensDisponibles("SN");
  assert.equal(sn.find((m) => m.cle === "enLigne")!.disponible, false);
  assert.ok(sn.filter((m) => m.cle !== "enLigne").every((m) => m.disponible));
});

test("checkout : paiement en ligne proposé seulement si activé et pays de la boutique couvert", () => {
  const r = lireReglagesPaiement({ enLigne: true });
  assert.equal(moyensPhysique(r, { paysClient: "CM", paysBoutique: "CM" }).enLigne, true);
  assert.equal(moyensPhysique(r, { paysClient: "GA", paysBoutique: "CM" }).enLigne, true); // payé avant l'envoi : client d'un autre pays accepté
  assert.equal(moyensPhysique(r, { paysClient: "SN", paysBoutique: "SN" }).enLigne, false);
  assert.equal(moyensPhysique(lireReglagesPaiement(null), { paysClient: "CM", paysBoutique: "CM" }).enLigne, false);
});

test("enregistrement : pays non couvert refusé, jamais aucun moyen, autres choix inchangés", () => {
  assert.deepEqual(validerReglagesPaiement({}, { enLigne: true }, "CM"), { ok: true, reglages: { livraison: true, whatsapp: true, livraisonHorsPays: false, enLigne: true } });
  assert.equal(validerReglagesPaiement({}, { enLigne: true }, "SN").ok, false);
  assert.equal(validerReglagesPaiement({}, { livraison: false, whatsapp: false }, "SN").ok, false);
  const seulEnLigne = validerReglagesPaiement({ whatsapp: false }, { livraison: false, enLigne: true }, "CM");
  assert.ok(seulEnLigne.ok && seulEnLigne.reglages.enLigne && !seulEnLigne.reglages.livraison && !seulEnLigne.reglages.whatsapp);
});

test("majoration en ligne physique : +10 % sur les articles, le marchand reçoit son prix, livraison hors commission", () => {
  assert.equal(MAJORATION_EN_LIGNE, 0.10);
  assert.equal(prixEnLigne(10000), 11000);
  assert.equal(prixEnLigne(2995), 3295);
  const lignes = [{ prix: prixEnLigne(10000), quantite: 2 }, { prix: prixEnLigne(4500), quantite: 1 }];
  const taux = tauxCommande(lignes, MAJORATION_EN_LIGNE);
  assert.ok(Math.abs(taux - 0.10) < 0.001);
  const total = 22000 + 4950 + 1500; // articles majorés + livraison
  const { montantNet, montantCommission } = partVendeur(total, 1500, taux, "XAF", lignes);
  assert.equal(montantNet, 20000 + 4500 + 1500);
  assert.equal(montantCommission, 2450);
});

test("Stella : configurer les moyens de paiement demande l'accord du marchand et le droit Paramètres", () => {
  assert.equal(estSensible("configurer_moyens_paiement", { enLigne: true }), true);
  assert.equal(estSensible("lister_moyens_paiement"), false);
  assert.equal(outilAutorise("configurer_moyens_paiement", TOUT_ECRITURE), true);
  assert.equal(outilAutorise("configurer_moyens_paiement", { ...TOUT_ECRITURE, parametres: "lecture" }), false);
  assert.equal(outilAutorise("lister_moyens_paiement", { ...TOUT_ECRITURE, parametres: "lecture" }), true);
});
