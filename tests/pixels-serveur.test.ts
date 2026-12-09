// Conversions serveur Releasit : un jeton par pixel, jeton commun en repli, envoi à tous les pixels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chiffrer } from "@/lib/chiffrement";
import { aDesJetons, ecrirePixels, envoyerAuxPixels, jetonPixel, lirePixels } from "@/lib/commande-express/pixels-serveur";

process.env.AUTH_SECRET ||= "secret-de-test-pixels";

const e = { numero: "AX-42", montant: 5000, devise: "XAF", telephone: "677000111", pays: "CM", nom: "Awa", produitIds: ["p1"] };

test("anciens réglages (un seul jeton chiffré) toujours lus, servent de repli à tous les pixels", () => {
  const ancien = { metaToken: chiffrer("EAA-commun"), modePurchase: "confirmation" };
  const p = lirePixels(ancien);
  assert.equal(p.metaToken, "EAA-commun");
  assert.deepEqual(p.metaJetons, {});
  assert.equal(jetonPixel(p, "meta", "111"), "EAA-commun");
  assert.equal(jetonPixel(p, "tiktok", "TT1"), undefined);
  assert.ok(aDesJetons(p));
  assert.equal(aDesJetons(lirePixels(null)), false);
});

test("jeton par pixel : chiffré, prioritaire sur le commun, gardé si vide, effacé par « - »", () => {
  const v1 = ecrirePixels({ metaToken: chiffrer("EAA-commun") }, { metaJetons: { "111": "EAA-111" }, tiktokJetons: { TT1: "tt-1" } });
  assert.ok(!JSON.stringify(v1).includes("EAA-111") && !JSON.stringify(v1).includes("tt-1"));
  const p = lirePixels(v1);
  assert.equal(jetonPixel(p, "meta", "111"), "EAA-111");
  assert.equal(jetonPixel(p, "meta", "222"), "EAA-commun");
  assert.equal(jetonPixel(p, "tiktok", "TT1"), "tt-1");
  assert.equal(lirePixels(ecrirePixels(v1, { metaJetons: { "111": "" } })).metaJetons?.["111"], "EAA-111");
  const v2 = ecrirePixels(v1, { metaJetons: { "111": "-" } });
  assert.equal(lirePixels(v2).metaJetons?.["111"], undefined);
  assert.equal(jetonPixel(lirePixels(v2), "meta", "111"), "EAA-commun");
  assert.equal(lirePixels(v2).tiktokJetons?.TT1, "tt-1");
});

test("envoi : chaque pixel avec son jeton, même event_id, un échec n'arrête pas les autres", async (t) => {
  const appels: { url: string; corps: any; jeton?: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    appels.push({ url, corps: JSON.parse(String(init.body)), jeton: (init.headers as Record<string, string>)["Access-Token"] });
    if (url.includes("/222/")) throw new Error("réseau coupé");
    return new Response(url.includes("tiktok") ? '{"code":0}' : '{"events_received":1}');
  });
  const p = lirePixels(ecrirePixels(null, { metaToken: "EAA-commun", metaJetons: { "111": "EAA-111" }, tiktokJetons: { TT1: "tt-1" } }));
  const r = await envoyerAuxPixels({ meta: ["111", "222", "333"], tiktok: ["TT1", "TT2"] }, p, e);

  assert.deepEqual(Object.keys(r).sort(), ["meta:111", "meta:222", "meta:333", "tiktok:TT1"]); // TT2 : aucun jeton
  assert.equal(r["meta:111"].ok, true);
  assert.equal(r["meta:222"].ok, false);
  assert.match(r["meta:222"].detail ?? "", /réseau coupé/);
  assert.equal(r["meta:333"].ok, true);
  assert.equal(r["tiktok:TT1"].ok, true);
  assert.ok(appels.find((a) => a.url.includes("/111/"))!.url.includes("access_token=EAA-111"));
  assert.ok(appels.find((a) => a.url.includes("/333/"))!.url.includes("access_token=EAA-commun"));
  assert.equal(appels.find((a) => a.url.includes("tiktok"))!.jeton, "tt-1");
  for (const a of appels) assert.equal(a.corps.data[0].event_id, "AX-42");
});

test("test d'un seul pixel : rien n'est envoyé aux autres", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => { urls.push(url); return new Response("{}"); });
  const p = lirePixels(ecrirePixels(null, { metaToken: "EAA-commun" }));
  const r = await envoyerAuxPixels({ meta: ["111", "222"], tiktok: [] }, p, e, { reseau: "meta", pixel: "222" });
  assert.deepEqual(Object.keys(r), ["meta:222"]);
  assert.equal(urls.length, 1);
});
