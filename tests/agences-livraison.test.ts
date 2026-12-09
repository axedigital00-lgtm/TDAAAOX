// Agences de livraison et livreurs indépendants : qui peut assigner quel livreur (lib/livraison-perimetre.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { agenceAcceptable, assignableParAgence, assignableParBoutique, lireLivreurDefaut, typeLivreur } from "@/lib/livraison-perimetre";

const mien = { tenantId: "b1", agenceId: null, actif: true };
const autreBoutique = { tenantId: "b2", agenceId: null, actif: true };
const independant = { tenantId: null, agenceId: null, actif: true };
const independantEnAttente = { tenantId: null, agenceId: null, actif: false };
const dAgenceA = { tenantId: null, agenceId: "a1", actif: true };
const dAgenceB = { tenantId: null, agenceId: "a2", actif: true };
const dAgenceASuspendu = { tenantId: null, agenceId: "a1", actif: false };

test("types de livreur", () => {
  assert.equal(typeLivreur(mien), "boutique");
  assert.equal(typeLivreur(independant), "independant");
  assert.equal(typeLivreur(dAgenceA), "agence");
});

test("une boutique assigne ses livreurs et les indépendants validés, jamais ceux d'une autre boutique ni d'une agence", () => {
  assert.ok(assignableParBoutique(mien, "b1"));
  assert.ok(assignableParBoutique(independant, "b1"));
  assert.ok(!assignableParBoutique(autreBoutique, "b1"));
  assert.ok(!assignableParBoutique(dAgenceA, "b1"));
});

test("une agence n'assigne que ses propres livreurs", () => {
  assert.ok(assignableParAgence(dAgenceA, "a1"));
  assert.ok(!assignableParAgence(dAgenceB, "a1"));
  assert.ok(!assignableParAgence(independant, "a1"));
  assert.ok(!assignableParAgence(mien, "a1"));
});

test("livreur suspendu ou en attente exclu partout", () => {
  assert.ok(!assignableParBoutique({ ...mien, actif: false }, "b1"));
  assert.ok(!assignableParBoutique(independantEnAttente, "b1"));
  assert.ok(!assignableParAgence(dAgenceASuspendu, "a1"));
});

test("agence : vérifiée et non suspendue seulement", () => {
  assert.ok(agenceAcceptable({ type: "societe", statutLegal: "verifie", suspendu: false }));
  assert.ok(!agenceAcceptable({ type: "societe", statutLegal: "en_revue", suspendu: false }));
  assert.ok(!agenceAcceptable({ type: "societe", statutLegal: "verifie", suspendu: true }));
  assert.ok(!agenceAcceptable({ type: "livreur", statutLegal: "verifie", suspendu: false }));
});

test("réglage par défaut : « je livre moi-même » sauf choix valide", () => {
  assert.deepEqual(lireLivreurDefaut({}), { mode: "moi_meme" });
  assert.deepEqual(lireLivreurDefaut(null), { mode: "moi_meme" });
  assert.deepEqual(lireLivreurDefaut({ livreurDefaut: { mode: "livreur" } }), { mode: "moi_meme" });
  assert.deepEqual(lireLivreurDefaut({ livreurDefaut: { mode: "agence", agenceId: "a1" } }), { mode: "agence", agenceId: "a1" });
  assert.deepEqual(lireLivreurDefaut({ livreurDefaut: { mode: "livreur", livreurId: "l1" } }), { mode: "livreur", livreurId: "l1" });
});
