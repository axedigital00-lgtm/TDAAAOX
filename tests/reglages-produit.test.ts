// Stella reconnaît le produit ; les réponses du client aux champs sont contrôlées par le serveur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nettoyerChamps, noterReponses, proposerReglages } from "@/lib/reglages-produit";

test("chaque produit reçoit un bouton et des champs adaptés", () => {
  assert.equal(proposerReglages({ nom: "Cours de piano", type: "formation" }, true).bouton, "Je m'inscris");
  assert.equal(proposerReglages({ nom: "Ebook : cuisine du Cameroun", type: "digital" }, true).bouton, "Télécharger l'ebook");
  assert.deepEqual(proposerReglages({ nom: "Ebook", type: "fichier" }, true).champs, []);
  assert.ok(proposerReglages({ nom: "Gâteau d'anniversaire", type: "physique" }, false).champs[0].requis);
  assert.equal(proposerReglages({ nom: "Robe wax", type: "physique" }, false).champs[0].label, "Votre taille");
  // La taille est déjà une variante : pas redemandée.
  assert.deepEqual(proposerReglages({ nom: "Robe wax", type: "physique", variantes: [{ nom: "Taille" }] }, false).champs, []);
  assert.equal(proposerReglages({ nom: "Savon noir", type: "physique" }, false).bouton, "Commander maintenant");
});

test("réponses : obligatoires, choix et formats vérifiés, libellés lus en base", () => {
  const champs = [{ label: "Taille", type: "choix", requis: true, options: ["S", "M"] }, { label: "Message", type: "texte", requis: false }];
  assert.match(noterReponses(champs, {}).erreur!, /Taille/);
  assert.match(noterReponses(champs, { Taille: "XXL" }).erreur!, /invalide/);
  assert.deepEqual(noterReponses(champs, { Taille: "M", Message: " Joyeux\nanniversaire ", Pirate: "x" }), { note: "Taille : M\nMessage : Joyeux anniversaire" });
  assert.deepEqual(noterReponses(null, undefined), { note: null });
  assert.equal(nettoyerChamps([{ label: "Choix seul", type: "choix", options: ["A"] }, { label: "" }]).length, 0);
});
