// La description générée est publiée telle quelle : jamais la réponse de discussion de Stella autour.
import { test } from "node:test"; import assert from "node:assert/strict";
import { nettoyerDescription } from "@/lib/gemini";
test("réponse de Stella réduite à la description", () => {
  const brut = `Bonjour ! Pour booster tes ventes, voici :\n\n"Boostez votre productivité avec ce PC portable haute performance, conçu pour allier rapidité et fiabilité. 🚀"\n\n**Petit conseil d'Axso :** N'oublie pas d'ajouter les specs !`;
  assert.equal(nettoyerDescription(brut), "Boostez votre productivité avec ce PC portable haute performance, conçu pour allier rapidité et fiabilité. 🚀");
  assert.equal(nettoyerDescription("Un sac solide et élégant."), "Un sac solide et élégant.");
});
test("citation légitime gardée", () => {
  const t = "Un bracelet perlé. Comme dit le proverbe « la beauté est dans les détails faits à la main avec soin ».";
  assert.equal(nettoyerDescription(t), t);
});
