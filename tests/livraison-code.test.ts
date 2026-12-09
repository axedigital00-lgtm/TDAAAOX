// Preuve de remise : code ou QR obligatoires, porte de sortie du marchand avec motif, seuils proche/arrivé.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ESSAIS_CODE, SEUIL_ARRIVE_M, SEUIL_PROCHE_M, contenuQrCode, deciderCodeLivraison, etapeProximite, lireQrCode, refusApresEssai, suivrePosition,
} from "@/lib/livraison-code";

const base = { attendu: "0427", essais: 0 };

test("bon code : accepté pour tout acteur, sans forçage", () => {
  for (const acteur of ["livreur", "marchand_interface", "marchand_axia"] as const) {
    assert.deepEqual(deciderCodeLivraison({ ...base, code: " 0427 ", acteur }), { issue: "accepte", force: false });
  }
});

test("le marchand n'est plus dispensé du code, Stella non plus", () => {
  for (const acteur of ["marchand_interface", "marchand_axia", "livreur"] as const) {
    const d = deciderCodeLivraison({ ...base, acteur });
    assert.equal(d.issue, "refuse");
    assert.equal((d as any).code, "code_requis");
  }
  // Un motif ne remplace pas le code tant que les essais ne sont pas épuisés.
  assert.equal(deciderCodeLivraison({ ...base, motif: "Client vu en personne", acteur: "marchand_interface" }).issue, "refuse");
});

test("mauvais code : essai compté puis message avec essais restants, blocage au 5e", () => {
  assert.deepEqual(deciderCodeLivraison({ ...base, code: "1111", acteur: "livreur" }), { issue: "incorrect" });
  assert.match(refusApresEssai(1, "livreur").error, /4 essai/);
  assert.equal(refusApresEssai(MAX_ESSAIS_CODE, "livreur").code, "code_bloque");
});

test("après blocage : seul le marchand depuis l'interface, avec un motif, peut confirmer", () => {
  const bloque = { ...base, essais: MAX_ESSAIS_CODE };
  assert.equal(deciderCodeLivraison({ ...bloque, code: "0427", acteur: "livreur" }).issue, "refuse");
  assert.equal(deciderCodeLivraison({ ...bloque, motif: "Client vérifié par appel", acteur: "marchand_axia" }).issue, "refuse");
  assert.equal(deciderCodeLivraison({ ...bloque, motif: "  ok ", acteur: "marchand_interface" }).issue, "refuse");
  assert.deepEqual(deciderCodeLivraison({ ...bloque, motif: "Client vérifié par appel", acteur: "marchand_interface" }), { issue: "accepte", force: true });
});

test("anciennes commandes sans code : livrables sans code", () => {
  assert.deepEqual(deciderCodeLivraison({ attendu: null, essais: 0, acteur: "marchand_axia" }), { issue: "accepte", force: false });
});

test("QR de remise : encodage et lecture, faux scans rejetés", () => {
  const qr = contenuQrCode("CMD-123", "0427");
  assert.equal(qr, "AXSO-LIV:CMD-123:0427");
  assert.equal(lireQrCode(qr), "0427");
  assert.equal(lireQrCode(qr, "CMD-123"), "0427");
  assert.equal(lireQrCode(qr, "CMD-999"), null);
  assert.equal(lireQrCode("0427"), null);
  assert.equal(lireQrCode("https://exemple.com/AXSO-LIV:CMD-123:0427"), null);
  assert.equal(lireQrCode("AXSO-LIV:CMD-123:12345"), null);
});

test("seuils proche puis arrivé, une seule fois chacun", () => {
  assert.equal(etapeProximite(SEUIL_PROCHE_M + 1, {}), null);
  assert.equal(etapeProximite(SEUIL_PROCHE_M, {}), "livreur_proche");
  assert.equal(etapeProximite(300, { proche: true }), null);
  assert.equal(etapeProximite(SEUIL_ARRIVE_M, { proche: true }), "livreur_arrive");
  assert.equal(etapeProximite(10, { proche: true, arrive: true }), null);
  assert.equal(etapeProximite(1000, { proche: true, arrive: true }), null);
});

test("suivrePosition : drapeaux conservés d'un point à l'autre", () => {
  const client = { lat: 4.05, lng: 9.7 };
  const t = new Date("2026-12-08T10:00:00Z");
  const loin = suivrePosition(null, { lat: 4.08, lng: 9.7 }, client, t); // ≈ 3,3 km
  assert.equal(loin.etape, null);
  const proche = suivrePosition(loin.position, { lat: 4.053, lng: 9.7 }, client, t); // ≈ 330 m
  assert.equal(proche.etape, "livreur_proche");
  assert.equal(suivrePosition(proche.position, { lat: 4.052, lng: 9.7 }, client, t).etape, null);
  const arrive = suivrePosition(proche.position, { lat: 4.0503, lng: 9.7 }, client, t); // ≈ 33 m
  assert.equal(arrive.etape, "livreur_arrive");
  assert.equal(suivrePosition(arrive.position, { lat: 4.0502, lng: 9.7 }, client, t).etape, null);
  // Sans position du client, aucune annonce.
  assert.equal(suivrePosition(null, client, { lat: null, lng: null }, t).etape, null);
});
