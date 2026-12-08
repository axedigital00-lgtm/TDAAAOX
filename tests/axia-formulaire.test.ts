// Mini-formulaire de Stella : nettoyé, retrouvé dans les résultats d'outils, réponses remises en message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nettoyerFormulaire, resultatFormulaire, formulaireDansActions, reponsesEnMessage } from "@/lib/axia/formulaire";

test("aller-retour : outil → conversation → message pour Stella", () => {
  const f = nettoyerFormulaire({
    titre: "Pantalon chino",
    questions: [
      { id: "prix", libelle: "Prix de vente", type: "nombre", requis: true, groupe: "Pantalon chino" },
      { id: "tailles", libelle: "Tailles disponibles", type: "cases", options: ["S", "M", "L", "S"], valeur: ["S", "M", "XXL"], groupe: "Pantalon chino" },
      { id: "x", libelle: "Choix sans option", type: "choix" },
      { libelle: "", type: "texte" },
      { libelle: "Stock", type: "inconnu" },
    ],
  });
  assert.ok(f);
  assert.equal(f.questions.length, 3);
  assert.deepEqual(f.questions[1].options, ["S", "M", "L"]);
  assert.deepEqual(f.questions[1].valeur, ["S", "M"]); // valeur hors options écartée
  assert.equal(f.questions[2].type, "texte");

  const lu = formulaireDansActions(["✅ autre chose", resultatFormulaire(f)]);
  assert.deepEqual(lu, f);
  assert.equal(formulaireDansActions(["OUVRIR_PAGE:/dashboard"]), null);
  assert.equal(nettoyerFormulaire({ questions: [] }), null);

  const msg = reponsesEnMessage(f, { prix: "15000", tailles: ["S", "L"] });
  assert.match(msg, /Prix de vente : 15000/);
  assert.match(msg, /Tailles disponibles : S, L/);
  assert.match(msg, /Stock : non renseigné/);
});
