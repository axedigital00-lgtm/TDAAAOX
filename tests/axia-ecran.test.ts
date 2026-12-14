// Stella et la page ouverte : proposition retrouvée dans les actions, contexte sans crochet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decrireEcran, remplissageDansActions, resultatRemplissage, nettoyerValeurs } from "@/lib/axia/ecran";
import { intentionRapide } from "@/lib/axia/intention-rapide";

test("aller-retour de la proposition et contexte de page", () => {
  const v = nettoyerValeurs([{ libelle: "Prix *", valeur: 5000 }, { libelle: "", valeur: "x" }, { libelle: "Description", valeur: "Ligne 1\nLigne 2" }]);
  assert.equal(v.length, 2);
  assert.deepEqual(remplissageDansActions(["autre", resultatRemplissage(v)]), v);
  assert.equal(remplissageDansActions(["OUVRIR_PAGE:/dashboard"]), null);
  const d = decrireEcran("Fichier [digital]", [{ libelle: "Nom", type: "texte", valeur: "a ] b" }, { libelle: "Catégorie", type: "choix", valeur: "", options: ["Ebooks", "Audio"] }]);
  assert.doesNotMatch(d, /[[\]]/);
  assert.match(d, /Catégorie » \(choix : Ebooks, Audio\) = vide/);
  // Le contexte ne gêne pas la navigation rapide.
  assert.equal((intentionRapide(`[Contexte : page. ${d}] ouvre les tarifs de livraison`) as any)?.chemin, "/dashboard/livraison");
});
