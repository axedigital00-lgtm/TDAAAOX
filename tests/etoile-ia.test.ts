// Rien de ce que Stella génère ne porte l'étoile « IA ».
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { argumentsSansEtoile, sansEtoileIA } from "@/lib/etoile-ia";

test("étoile remplacée ou retirée selon sa place", () => {
  assert.equal(sansEtoileIA("✨ Nos soins"), "Nos soins");
  assert.equal(sansEtoileIA("Retour facile ✦ Paiement sécurisé"), "Retour facile • Paiement sécurisé");
  assert.equal(sansEtoileIA("Merci 🌟"), "Merci");
  assert.deepEqual(argumentsSansEtoile({ items: [{ icone: "✨", titre: "✨ Qualité" }], note: "⭐ 5/5" }), { items: [{ icone: "✓", titre: "Qualité" }], note: "⭐ 5/5" });
  assert.equal(sansEtoileIA("<span>✦</span>"), "<span>✓</span>");
});

test("textes de départ des boutiques sans étoile", () => {
  for (const f of ["lib/generate-store-config.ts", "lib/ai-agent.ts", "lib/agents/growth.ts", "lib/agents/revenue.ts", "lib/agents/fidelite.ts"])
    assert.doesNotMatch(readFileSync(f, "utf8"), /[✨✦✧🌟💫]/u, f);
});
