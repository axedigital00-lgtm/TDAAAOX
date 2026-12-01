// Releasit COD AXSO : Google Sheets (colonnes, routage vers plusieurs feuilles, signature du retour).
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.AUTH_SECRET ||= "secret-de-test";
import { COLONNES, entetes, feuillesPour, lettre, ligneFeuille, lireColonnes, lireRegle, plage, resultatDepuisFeuille, retourValide, schemaRetour, scriptRetour, signerRetour, type CommandeFeuille } from "@/lib/commande-express/sheets-regles";

const commande: CommandeFeuille = { numero: "AX-1", creeLe: new Date("2026-12-01T10:20:00Z"), statut: "a_confirmer", nom: "=HYPERLINK(1)", telephone: "+237690000000", email: null, ville: "Douala", quartier: null, repere: null, position: null, produits: "2 × Savon", quantite: 2, sousTotal: 3000, livraison: 1000, total: 4000, devise: "XAF", source: null, campagne: null, risque: 10, verifiee: true, note: null, agent: null, champs: null, statutLivraison: "en_attente", suivi: null };

test("colonnes : n° en premier, statut toujours là, inconnues et doublons retirés", () => {
  assert.deepEqual(lireColonnes(["total", "total", "inconnue", "ville"]), ["numero", "statut", "total", "ville"]);
  assert.equal(lireColonnes(["ville", "statut", "numero"])[0], "numero");
  assert.ok(lireColonnes(null).length > 5);
  for (const k of Object.keys(COLONNES)) assert.ok(["string", "number"].includes(typeof COLONNES[k].valeur(commande)), k);
  assert.deepEqual(ligneFeuille(commande, ["numero", "statut", "total"]), ["AX-1", "À confirmer", 4000]);
  assert.deepEqual(entetes(["numero", "statut"]), ["N° commande", "Statut"]);
});

test("routage : ville sans accents, produit, « autres », plusieurs feuilles à la fois", () => {
  const f = (id: string, regle: unknown) => ({ id, regle: lireRegle(regle) });
  const l = [f("t", { type: "toutes" }), f("d", { type: "ville", valeurs: ["douala"] }), f("p", { type: "produit", valeurs: ["p1"] }), f("a", { type: "autres" })];
  const ids = (ville: string, produitIds: string[]) => feuillesPour(l, { ville, produitIds }).map((x) => x.id).join("");
  assert.equal(ids("DOUALA ", []), "td"); assert.equal(ids("Yaoundé", ["p1"]), "tp"); assert.equal(ids("Kribi", []), "ta"); assert.equal(ids("Douala", ["p1"]), "tdp");
  assert.equal(lireRegle({ type: "ville", valeurs: [] }).type, "toutes"); // règle vide illisible : rien n'est perdu
});

test("adresses de cellules", () => {
  assert.equal(lettre(0), "A"); assert.equal(lettre(25), "Z"); assert.equal(lettre(26), "AA"); assert.equal(plage("L'été", "A1"), "'L''été'!A1");
});

test("retour des statuts : signature, fenêtre de 5 min, valeurs modifiées refusées", () => {
  const base = { boutique: "cmtest12345", numero: "AX-1", statut: "Confirmée", horodatage: 1_700_000_000_000 };
  const r = schemaRetour.parse({ ...base, signature: signerRetour("s", base) });
  assert.ok(retourValide("s", r, base.horodatage + 60_000));
  assert.ok(!retourValide("s", r, base.horodatage + 6 * 60_000));
  assert.ok(!retourValide("autre", r, base.horodatage));
  assert.ok(!retourValide("s", { ...r, statut: "Annulée" }, base.horodatage));
  assert.ok(!retourValide("s", { ...r, boutique: "cmautre9999" }, base.horodatage));
  assert.equal(schemaRetour.safeParse({ ...base, signature: "zz" }).success, false);
  assert.equal(resultatDepuisFeuille("confirmee"), "confirmee"); assert.equal(resultatDepuisFeuille("FAUX NUMÉRO"), "faux_numero");
  assert.equal(resultatDepuisFeuille("À confirmer"), null); assert.equal(resultatDepuisFeuille("n'importe"), null);
});

test("script de la feuille : syntaxe valide, même texte signé que le serveur", () => {
  const s = scriptRetour({ url: "https://x.test/a", boutique: 'cm"1', secret: "abc" });
  assert.doesNotThrow(() => new Function(s));
  assert.ok(s.includes('[r.boutique, r.numero, r.statut, r.horodatage].join("\\n")'));
});

