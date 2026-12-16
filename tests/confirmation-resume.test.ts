import { test } from "node:test";
import assert from "node:assert/strict";
import { resumerArgs } from "../lib/axia/confirmation";

test("demande de validation en langage courant, sans JSON ni identifiant", () => {
  const r = resumerArgs({
    produitId: "cmx123", prix: 15000, actif: true, description: "<p>Un <b>beau</b> sac</p>",
    champsCommande: [{ label: "Taille", type: "select", requis: true }, { label: "Couleur", type: "text" }],
    images: ["https://x.test/a.jpg", "https://x.test/b.jpg"], texteBoutonAchat: "Je commande",
  });
  assert.equal(r, "Prix : 15 000\nEn vente : oui\nDescription : Un beau sac\nChamps du formulaire de commande : Taille, Couleur\nPhotos : 2 éléments\nTexte du bouton d'achat : Je commande");
  assert.doesNotMatch(r, /[{}\[\]"]|cmx123/);
});
