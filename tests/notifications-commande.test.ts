// Matrice des notifications de commande (lib/notifications-commande.ts) : chaque étape prévient le
// client, aucun canal en double, clés d'idempotence stables, règles marchand / livreur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MATRICE, TEXTES_CLIENT, cleEnvoi, planifier, type EtapeCommande } from "@/lib/notifications-commande";

const ETAPES = Object.keys(MATRICE) as EtapeCommande[];
const ctx = { commandeId: "c1", livreurId: "l1", tentative: 0, livreurToken: "abcdefgh123" };

test("chaque étape a au moins un canal client, sans doublon", () => {
  assert.equal(ETAPES.length, 15);
  for (const e of ETAPES) {
    assert.ok(MATRICE[e].client?.length, `${e} : aucun canal client`);
    for (const canaux of Object.values(MATRICE[e])) assert.equal(new Set(canaux).size, canaux!.length, `${e} : canal en double`);
  }
});

test("chaque message client porte le lien de suivi et le nom de la boutique", () => {
  const infos = { numero: "A1", boutique: "Chez Awa", lien: "https://awa.axsoafrica.com/tracking/x", client: "Paul", ville: "Douala", adresse: "Rue 1", montant: "5 000 FCFA", articles: 2, livreur: null, code: "0427", raison: null, especes: false, complement: null, whatsappCommande: false };
  for (const e of ETAPES) {
    const { titre, message } = TEXTES_CLIENT[e](infos);
    assert.ok(message.includes(infos.lien), `${e} : lien de suivi absent`);
    assert.ok(`${titre} ${message}`.includes("Chez Awa"), `${e} : boutique absente`);
  }
  const route = TEXTES_CLIENT.en_livraison(infos).message;
  assert.match(route, /0427/);
  assert.match(route, /la boutique/);
  assert.match(TEXTES_CLIENT.en_livraison({ ...infos, livreur: "Moussa" }).message, /Moussa/);
});

test("clé d'idempotence stable, nouvelle à chaque tentative ou livreur, aucune pour le code renvoyé", () => {
  assert.equal(cleEnvoi("confirmee", "client", ctx), cleEnvoi("confirmee", "client", { ...ctx }));
  assert.notEqual(cleEnvoi("confirmee", "client", ctx), cleEnvoi("confirmee", "marchand", ctx));
  assert.notEqual(cleEnvoi("en_livraison", "client", ctx), cleEnvoi("en_livraison", "client", { ...ctx, tentative: 1 }));
  assert.notEqual(cleEnvoi("tentative_echouee", "client", { ...ctx, tentative: 1 }), cleEnvoi("tentative_echouee", "client", { ...ctx, tentative: 2 }));
  assert.notEqual(cleEnvoi("livreur_assigne", "livreur", ctx), cleEnvoi("livreur_assigne", "livreur", { ...ctx, livreurId: "l2" }));
  assert.equal(cleEnvoi("code_renvoye", "client", ctx), null);
});

test("le marchand n'est pas prévenu de ses propres actions ; livreur seulement s'il y en a un", () => {
  const dest = (e: EtapeCommande, c: object) => planifier(e, { ...ctx, ...c }).map((l) => l.destinataire).sort();
  assert.deepEqual(dest("en_livraison", { acteur: "livreur" }), ["client", "marchand"]);
  assert.deepEqual(dest("en_livraison", { acteur: "marchand" }), ["client"]);
  assert.deepEqual(dest("annulee", { acteur: "marchand" }), ["client", "livreur"]);
  assert.deepEqual(dest("annulee", { acteur: "marchand", livreurId: null }), ["client"]);
  // Livreur remplacé : l'ancien est prévenu, le client n'a que le message du nouveau livreur.
  assert.deepEqual(dest("livreur_retire", { acteur: "marchand", remplace: true }), ["livreur"]);
  assert.deepEqual(dest("livreur_retire", { acteur: "marchand" }), ["client", "livreur"]);
  assert.deepEqual(dest("livreur_assigne", { acteur: "agence" }), ["client", "livreur", "marchand"]);
});
