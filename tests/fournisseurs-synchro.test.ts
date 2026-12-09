// Synchro fournisseurs (dropshipping) : règles de prix, décisions d'alerte et de pause,
// lecture des fichiers de prix, client CJdropshipping (fetch simulé, aucun appel réel).
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrondirPrix, convertirCout, deciderChangement, lignesPrixFournisseur, prixDeVente, type EtatProduit, type ReglesSynchro } from "@/lib/fournisseurs/regles";
import { connecteurCJ, jetonsCJ, type JetonsCJ } from "@/lib/fournisseurs/cj";
import { lireTableur } from "@/lib/excel";

const REGLES: ReglesSynchro = {
  margeMode: "pourcentage", margeAuto: 0.5, margeFixe: null, paliers: [], arrondiPrix: null, prixBarrePct: null,
  prixAuto: false, stockAuto: true, actionRupture: "stock0", margeMin: 0.2,
};
const PRODUIT: EtatProduit = { prix: 15000, prixCompare: null, actif: true, prixFournisseur: 10000, stockFournisseur: 50, pauseFournisseur: null, protege: false };

test("arrondi psychologique : toujours vers le haut, terminaison réglable", () => {
  assert.equal(arrondirPrix(12345, "900"), 12900);
  assert.equal(arrondirPrix(12950, "900"), 13900);
  assert.equal(arrondirPrix(12900, "900"), 12900);
  assert.equal(arrondirPrix(12001, "990"), 12990);
  assert.equal(arrondirPrix(1234.2, null), 1235);
  assert.equal(arrondirPrix(1234, "abc"), 1234); // terminaison invalide : entier supérieur
});

test("prixDeVente : pourcentage, montant fixe, paliers, prix barré", () => {
  assert.deepEqual(prixDeVente(10000, REGLES), { prix: 15000, prixCompare: null });
  assert.deepEqual(prixDeVente(10000, { ...REGLES, margeMode: "fixe", margeFixe: 3000 }), { prix: 13000, prixCompare: null });
  assert.deepEqual(prixDeVente(10000, { ...REGLES, arrondiPrix: "900", prixBarrePct: 0.3 }), { prix: 15900, prixCompare: 20900 });
  const paliers = { ...REGLES, paliers: [{ jusqua: 5000, mode: "pourcentage" as const, valeur: 1 }, { jusqua: 20000, mode: "fixe" as const, valeur: 4000 }] };
  assert.equal(prixDeVente(3000, paliers).prix, 6000); // ×2 sous 5 000
  assert.equal(prixDeVente(12000, paliers).prix, 16000); // +4 000 jusqu'à 20 000
  assert.equal(prixDeVente(30000, paliers).prix, 45000); // au-delà : règle de base +50 %
});

test("coût en hausse, prix automatique désactivé : nouveau prix PROPOSÉ, prix inchangé", () => {
  const d = deciderChangement(PRODUIT, REGLES, 11000, 50);
  assert.equal(d.coutChange, true);
  assert.equal(d.statut, "en_attente");
  assert.equal(d.alerte, "cout");
  assert.equal(d.prixPropose, 16500);
  assert.equal(d.maj.prix, undefined);
  assert.equal(d.maj.prixFournisseur, 11000);
  assert.equal(Math.round(d.margeActuelle * 1000), 267); // (15 000 − 11 000) / 15 000
});

test("prix automatique activé : appliqué ; mais jamais pour un prix fixé dans AXSO Sourcing", () => {
  const d = deciderChangement({ ...PRODUIT, prixCompare: 12000 }, { ...REGLES, prixAuto: true }, 11000, 50);
  assert.equal(d.statut, "applique");
  assert.equal(d.maj.prix, 16500);
  assert.equal(d.maj.prixCompare, null); // ancien prix barré sous le nouveau prix : retiré
  assert.equal(d.alerte, null);
  const protege = deciderChangement({ ...PRODUIT, protege: true }, { ...REGLES, prixAuto: true }, 11000, 50);
  assert.equal(protege.maj.prix, undefined);
  assert.equal(protege.statut, "en_attente");
});

test("petit écart de coût (taux de change) : rien n'est signalé", () => {
  const d = deciderChangement(PRODUIT, REGLES, 10150, 50);
  assert.equal(d.coutChange, false);
  assert.equal(d.statut, null);
  assert.equal(d.alerte, null);
  assert.equal(d.maj.prixFournisseur, undefined);
});

test("marge minimum : sous le seuil, produit mis en pause (jamais vendu à perte), puis relancé", () => {
  const d = deciderChangement(PRODUIT, REGLES, 13000, 50);
  assert.equal(d.maj.actif, false);
  assert.equal(d.maj.pauseFournisseur, "marge");
  assert.equal(d.alerte, "marge");
  // Coût revenu à la normale : la synchro lève SA pause.
  const ok = deciderChangement({ ...PRODUIT, actif: false, prixFournisseur: 13000, pauseFournisseur: "marge" }, REGLES, 10000, 50);
  assert.equal(ok.maj.actif, true);
  assert.equal(ok.maj.pauseFournisseur, null);
  // Produit désactivé par le marchand lui-même : la synchro n'y touche pas.
  const manuel = deciderChangement({ ...PRODUIT, actif: false }, REGLES, 10000, 50);
  assert.equal(manuel.maj.actif, undefined);
});

test("rupture : masquer, stock 0 ou prévenir seulement ; retour en stock", () => {
  const masquer = deciderChangement(PRODUIT, { ...REGLES, actionRupture: "masquer" }, 10000, 0);
  assert.deepEqual([masquer.maj.actif, masquer.maj.pauseFournisseur, masquer.alerte], [false, "rupture", "rupture"]);
  const stock0 = deciderChangement(PRODUIT, { ...REGLES, stockAuto: false }, 10000, 0);
  assert.deepEqual([stock0.maj.stock, stock0.maj.actif, stock0.alerte], [0, undefined, "rupture"]);
  const prevenir = deciderChangement(PRODUIT, { ...REGLES, stockAuto: false, actionRupture: "prevenir" }, 10000, 0);
  assert.deepEqual([prevenir.maj.stock, prevenir.maj.actif, prevenir.alerte, prevenir.statut], [undefined, undefined, "rupture", "info"]);
  const retour = deciderChangement({ ...PRODUIT, actif: false, stockFournisseur: 0, pauseFournisseur: "rupture" }, { ...REGLES, actionRupture: "masquer" }, 10000, 12);
  assert.deepEqual([retour.maj.actif, retour.maj.pauseFournisseur, retour.maj.stock, retour.alerte], [true, null, 12, "retour"]);
  // Stock qui bouge sans rupture : stock mis à jour, aucune notification.
  const bouge = deciderChangement(PRODUIT, REGLES, 10000, 42);
  assert.deepEqual([bouge.maj.stock, bouge.alerte, bouge.statut], [42, null, null]);
});

test("fichier de prix : colonnes reconnues, nombres à la française, lignes fautives listées", async () => {
  const csv = new TextEncoder().encode("Référence;Prix d'achat;Stock\nCJ-1;12,50;8\nCJ-2;12.500;\n;3;1\nCJ-4;abc;2\n");
  // « Prix d'achat » n'est pas une colonne connue : il faut « Prix » ou « Coût ».
  assert.match(lignesPrixFournisseur(await lireTableur("p.csv", csv)).erreurs[0], /Colonnes introuvables/);
  const ok = new TextEncoder().encode("Référence;Coût;Stock\nCJ-1;12,50;8\nCJ-2;12.500;\n;3;1\nCJ-4;abc;2\nCJ-5;1 234,50;x\n");
  const { offres, erreurs } = lignesPrixFournisseur(await lireTableur("p.csv", ok));
  assert.deepEqual(offres, [{ ref: "CJ-1", cout: 12.5, stock: 8 }, { ref: "CJ-2", cout: 12500, stock: null }]);
  assert.equal(erreurs.length, 3);
});

test("conversion du coût : via les taux XAF, null si un taux manque", () => {
  const taux = { XAF: 1, XOF: 1, USD: 0.0016 };
  assert.equal(convertirCout(10, "USD", "XAF", taux), 6250);
  assert.equal(convertirCout(10, "XAF", "XAF", taux), 10);
  assert.equal(convertirCout(10, "ZZZ", "XAF", taux), null);
});

// ─── Client CJ ────────────────────────────────────────────────────────────────

type Appel = { url: string; corps?: any; jeton?: string | null };
function fauxFetch(reponses: Record<string, (a: Appel) => unknown>) {
  const appels: Appel[] = [];
  const f = (async (url: URL, init: RequestInit) => {
    const a: Appel = { url: url.toString(), corps: init.body ? JSON.parse(String(init.body)) : undefined, jeton: new Headers(init.headers).get("CJ-Access-Token") };
    appels.push(a);
    const cle = Object.keys(reponses).find((k) => a.url.includes(k));
    if (!cle) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(reponses[cle](a)), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, appels };
}
const ok = (data: unknown) => ({ code: 200, result: true, message: "Success", data });
const JETON = { accessToken: "A1", accessTokenExpiryDate: "2027-06-01T00:00:00+08:00", refreshToken: "R1", refreshTokenExpiryDate: "2027-06-01T00:00:00+08:00" };

test("CJ : jeton obtenu avec la clé, gardé tant qu'il est valide, rafraîchi à l'expiration", async () => {
  const { f, appels } = fauxFetch({ getAccessToken: () => ok(JETON), refreshAccessToken: () => ok({ ...JETON, accessToken: "A2" }) });
  const j = await jetonsCJ("CJ123@api@cle", null, f, Date.parse("2026-12-09"));
  assert.equal(j.accessToken, "A1");
  assert.deepEqual(appels[0].corps, { apiKey: "CJ123@api@cle" });
  assert.equal(await jetonsCJ("cle", j, f, Date.parse("2026-12-09")), j); // encore valide : aucun appel
  const expire: JetonsCJ = { ...j, accessExp: Date.parse("2026-12-01"), refreshExp: Date.parse("2027-06-01") };
  assert.equal((await jetonsCJ("cle", expire, f, Date.parse("2026-12-09"))).accessToken, "A2");
  assert.equal(appels.length, 2);
});

test("CJ : clé refusée → erreur claire", async () => {
  const { f } = fauxFetch({ getAccessToken: () => ({ code: 1601000, result: false, message: "User not find", data: null }) });
  await assert.rejects(jetonsCJ("mauvaise", null, f), /CJdropshipping : User not find/);
});

test("CJ : lecture prix (USD) et stock d'une variante, variante retirée ignorée, jeton enregistré", async () => {
  const enregistres: JetonsCJ[] = [];
  const { f, appels } = fauxFetch({
    getAccessToken: () => ok(JETON),
    queryByVid: (a) => a.url.includes("vid=V1")
      ? ok({ vid: "V1", variantSku: "CJ-1-Noir", variantSellPrice: 4.2, inventories: [{ countryCode: "CN", totalInventory: 100 }, { countryCode: "US", totalInventory: 5 }] })
      : { code: 1603001, result: false, message: "Variant not found", data: null },
  });
  const cj = connecteurCJ("cle", null, { fetch: f, pauseMs: 0, surJetons: (j) => { enregistres.push(j); } });
  assert.deepEqual(await cj.lireOffres(["V1", "V9"]), [{ ref: "V1", cout: 4.2, devise: "USD", stock: 105 }]);
  assert.equal(enregistres.length, 1);
  assert.equal(appels.find((a) => a.url.includes("queryByVid"))!.jeton, "A1");
  assert.match(appels[1].url, /features=enable_inventory/);
});

test("CJ : jeton refusé en cours de route → redemandé une fois ; recherche par lien produit", async () => {
  let refus = true;
  const { f, appels } = fauxFetch({
    getAccessToken: () => ok(JETON),
    "product/query": (a) => {
      if (refus) { refus = false; return { code: 1600001, result: false, message: "Invalid token", data: null }; }
      assert.match(a.url, /pid=ABC-123/);
      return ok({ variants: [{ vid: "V1", variantSku: "S1", variantNameEn: "Noir", variantSellPrice: 3, inventories: [] }, { vid: "V2", variantSku: "S2", variantSellPrice: 0 }] });
    },
  });
  const jetons: JetonsCJ = { accessToken: "VIEUX", accessExp: Date.now() + 86400_000 * 30, refreshToken: "R", refreshExp: Date.now() + 86400_000 * 30 };
  const cj = connecteurCJ("cle", jetons, { fetch: f, pauseMs: 0 });
  const vs = await cj.chercher("https://cjdropshipping.com/product/montre-p-ABC-123.html");
  assert.deepEqual(vs, [{ vid: "V1", sku: "S1", nom: "Noir", cout: 3, stock: null }]);
  assert.equal(appels.filter((a) => a.url.includes("getAccessToken")).length, 1);
});
