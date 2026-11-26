// Releasit COD AXSO, extensions : tourniquet et scripts, code WhatsApp, réputation partagée, CSS nettoyé,
// Google Sheets (ligne, signatures, retour des statuts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentSuivant, lireEquipe, scriptPour } from "@/lib/commande-express/equipe";
import { codeRequis, masquer } from "@/lib/commande-express/otp";
import { scoreRisque } from "@/lib/commande-express/risque";
import { nettoyerCss, schemaFormulaire } from "@/lib/commande-express/formulaire";
import { cleRetour, cleRetourValide, etatConnexion, ligneCommande, lireEtat, resultatDepuisFeuille, scriptRetour } from "@/lib/commande-express/sheets";

process.env.AUTH_SECRET ||= "secret-de-test-releasit";

test("tourniquet : chacun son tour, puis on recommence ; rien si désactivé", () => {
  let e = lireEquipe({ tourniquet: true, agents: ["a", "b", "c"], prochain: 0 });
  const vus: (string | null)[] = [];
  for (let i = 0; i < 4; i++) { const r = agentSuivant(e); vus.push(r.agentId); e = { ...e, prochain: r.prochain }; }
  assert.deepEqual(vus, ["a", "b", "c", "a"]);
  assert.equal(agentSuivant(lireEquipe({ tourniquet: false, agents: ["a"] })).agentId, null);
  assert.equal(agentSuivant(lireEquipe({ tourniquet: true, agents: [] })).agentId, null);
  assert.equal(agentSuivant(lireEquipe({ tourniquet: true, agents: ["a", "b"], prochain: 7 })).agentId, "b");
});

test("scripts : celui du produit d'abord, sinon le script par défaut", () => {
  const s = { defaut: "Bonjour {nom}", parProduit: { p2: "Taille ?" } };
  assert.equal(scriptPour(s, ["p1", "p2"]), "Taille ?");
  assert.equal(scriptPour(s, ["p1"]), "Bonjour {nom}");
  assert.equal(scriptPour({}, ["p1"]), null);
});

test("code WhatsApp : toujours, au-dessus d'un montant, ou si le risque est élevé", () => {
  assert.equal(codeRequis({ actif: false, seuil: 0, siRisque: false }, 99999, 99), false);
  assert.equal(codeRequis({ actif: true, seuil: 0, siRisque: false }, 1000, 0), true);
  assert.equal(codeRequis({ actif: true, seuil: 20000, siRisque: false }, 15000, 0), false);
  assert.equal(codeRequis({ actif: true, seuil: 20000, siRisque: false }, 25000, 0), true);
  assert.equal(codeRequis({ actif: true, seuil: 0, siRisque: true }, 5000, 40), false);
  assert.equal(codeRequis({ actif: true, seuil: 0, siRisque: true }, 5000, 70), true);
  assert.equal(masquer("+237677112233"), "+2376•• ••• 233");
});

test("réputation partagée : signalé ailleurs augmente le score, plus fort si plusieurs boutiques", () => {
  const base = { telephoneValide: true, nom: "Awa Diallo", quantite: 1, dureeMs: 30000, jetonValide: true, memeIp24h: 0, historique: { livrees: 0, refusees: 0, fauxNumero: 0, dernieres24h: 0 } };
  assert.equal(scoreRisque({ ...base, ailleurs: 1 }).score, 20);
  assert.equal(scoreRisque({ ...base, ailleurs: 3 }).score, 35);
  assert.equal(scoreRisque({ ...base, ailleurs: 0 }).score, 0);
});

test("CSS personnalisé : imports, ressources externes, balises et scripts retirés", () => {
  const css = nettoyerCss('.axce-boite{color:red}</style><script>x</script>@import url(http://x.y/a.css); .b{background:url("https://evil/x.png")} .c{background:url(data:image/png;base64,AA)} .d{width:expression(alert(1))} .e{background:javascript:alert(1)}');
  assert.ok(css.includes(".axce-boite{color:red}"));
  for (const interdit of ["</style", "<script", "@import", "https://evil", "expression(", "javascript:"]) assert.ok(!css.includes(interdit), interdit);
  assert.ok(css.includes("data:image/png"));
  assert.equal(schemaFormulaire.parse({ css: "<style>.a{}</style>" }).css, ".a{}");
});

test("Google Sheets : ligne complète, téléphone gardé en texte, statut en clair", () => {
  const l = ligneCommande(
    { numero: "AX-1", createdAt: new Date("2026-12-01T10:30:00Z"), clientNom: "Awa", clientTelephone: "+237677112233", ville: "Douala", montantTotal: 13000, devise: "XAF", lignes: [{ nom: "Café", quantite: 2 }] },
    { quartier: "Akwa", repere: null, statutConfirmation: "confirmee", source: { fbclid: "x" }, scoreRisque: 12, noteConfirmation: "Après 17 h" },
  );
  assert.deepEqual(l, ["AX-1", "2026-12-01 10:30", "Awa", "'+237677112233", "Douala", "Akwa", "", "2 × Café", 2, 13000, "XAF", "Confirmée", "facebook", 12, "Après 17 h"]);
});

test("Google Sheets : connexion signée 10 min, clé de retour propre à chaque boutique, statuts reconnus", () => {
  const e = etatConnexion("boutique-a");
  assert.equal(lireEtat(e), "boutique-a");
  assert.equal(lireEtat(e.replace("boutique-a", "boutique-b")), null);
  assert.equal(lireEtat(etatConnexion("boutique-a", Date.now() - 11 * 60_000)), null);
  assert.equal(cleRetourValide("boutique-a", cleRetour("boutique-a")), true);
  assert.equal(cleRetourValide("boutique-b", cleRetour("boutique-a")), false);
  assert.equal(resultatDepuisFeuille("Confirmée"), "confirmee");
  assert.equal(resultatDepuisFeuille(" faux numéro "), "faux_numero");
  assert.equal(resultatDepuisFeuille("À confirmer"), null);
  const script = scriptRetour("https://www.axsoafrica.com", "boutique-a");
  assert.ok(script.includes(cleRetour("boutique-a")) && script.includes("/api/commande-express/sheets/statut"));
  assert.ok(!script.includes(process.env.AUTH_SECRET!));
});
