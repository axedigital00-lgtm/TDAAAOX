// Affiliation (lib/affiliation-regles.ts) : taux minimum Axso, base de calcul, disponibilité.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tauxAffilie, PART_MARCHAND_DEFAUT, commissionCommande, etatCommission, estAutoReferencement } from "@/lib/affiliation-regles";
import { prixClient, tauxCommande, repartitionNumerique } from "@/lib/pricing";

for (const type of ["service", "abonnement", "parcours"]) {
  test(`tarification et affiliation numériques pour un ${type}`, () => {
    // Numérique : le client paie le prix du marchand (commission de 10 % prélevée, pas ajoutée).
    const prix = prixClient(10000, 0.10, type);
    assert.equal(prix, 10000);
    const taux = tauxCommande([{ prix, quantite: 1, type }], 0.10);
    assert.ok(Math.abs(taux) < 1e-9);
    assert.equal(commissionCommande({ lignes: [ligne(prix, type)], montantTotal: prix, montantLivraison: 0, tauxCommission: taux, partMarchand: 20, devise: "XAF" }), 6700);
  });
}

test("part du marchand 20 % par défaut : Axso garde 13 % du numérique, l'affilié reçoit le reste", () => {
  assert.equal(PART_MARCHAND_DEFAUT, 20);
  assert.ok(Math.abs(tauxAffilie(true, 20) - 0.67) < 1e-9);
  assert.equal(tauxAffilie(false, 20), 0.8);
  assert.equal(tauxAffilie(true, 90), 0); // jamais négatif
  // Numérique à 10 000 : Axso 1 300, affilié 6 700, marchand 2 000.
  const { vendeur } = repartitionNumerique(10000, "XAF");
  assert.equal(vendeur - commissionCommande({ lignes: [ligne(10000, "digital")], montantTotal: 10000, montantLivraison: 0, tauxCommission: 0, partMarchand: 20, devise: "XAF" }), 2000);
});

const ligne = (prix: number, type = "physique", affiliationActive = true) => ({ prix, quantite: 1, produit: { affiliationActive, type } });

test("commission sur le prix du vendeur : majoration Axso et livraison exclues", () => {
  // Client paie 11 000 (10 000 vendeur + 10 %) + 2 000 de livraison → 80 % de 10 000 (livraison : au marchand).
  assert.equal(commissionCommande({ lignes: [ligne(11000)], montantTotal: 13000, montantLivraison: 2000, tauxCommission: 0.1, partMarchand: 20, devise: "XAF" }), 8000);
});

test("produit non ouvert aux affiliés : rien ; remise : base réduite d'autant", () => {
  assert.equal(commissionCommande({ lignes: [ligne(11000, "physique", false)], montantTotal: 11000, montantLivraison: 0, tauxCommission: 0.1, partMarchand: 20, devise: "XAF" }), 0);
  assert.equal(commissionCommande({ lignes: [ligne(11000)], montantTotal: 5500, montantLivraison: 0, tauxCommission: 0.1, partMarchand: 20, devise: "XAF" }), 4000);
});

test("disponible 48 h après la livraison, jamais avant", () => {
  const c = { statut: "pending", retraitId: null };
  const maintenant = new Date("2026-10-27T12:00:00Z");
  assert.equal(etatCommission(c, { statut: "expediee", livreeAt: null }, maintenant), "en_attente");
  assert.equal(etatCommission(c, { statut: "livree", livreeAt: new Date("2026-10-26T12:00:00Z") }, maintenant), "en_attente");
  assert.equal(etatCommission(c, { statut: "livree", livreeAt: new Date("2026-10-25T11:00:00Z") }, maintenant), "disponible");
  assert.equal(etatCommission({ statut: "pending", retraitId: "r1" }, null, maintenant), "versee");
  assert.equal(etatCommission({ statut: "rejetee" }, null, maintenant), "annulee");
});

test("auto-référencement : même e-mail ou même numéro (indicatif ignoré)", () => {
  const aff = { email: "Awa@x.com", telephone: "+237 690 00 00 00" };
  assert.ok(estAutoReferencement(aff, { clientEmail: "awa@x.com ", clientTelephone: "1" }));
  assert.ok(estAutoReferencement(aff, { clientEmail: null, clientTelephone: "690000000" }));
  assert.ok(!estAutoReferencement(aff, { clientEmail: "b@x.com", clientTelephone: "691111111" }));
});
