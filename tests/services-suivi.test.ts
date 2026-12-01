// Services & quotas : paliers, alertes sans répétition, échéances, détection des refus.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SERVICES, decisionAlerte, enXaf, estQuota, feu, palier, periodeDe, bornesPeriode, epuisementEstime, rappelAvant } from "@/lib/services-suivi/regles";

test("paliers", () => {
  assert.deepEqual([69, 70, 90, 100, 140].map((n) => palier(n, 100)), [0, 70, 90, 100, 100]);
  assert.equal(palier(null, 100), 0); assert.equal(palier(50, null), 0);
});

test("une alerte par palier et par période, puis le retour à la normale", () => {
  assert.equal(decisionAlerte({ niveau: 0, periode: null }, 70, "2026-12-01"), "alerte");
  assert.equal(decisionAlerte({ niveau: 70, periode: "2026-12-01" }, 70, "2026-12-01"), null);
  assert.equal(decisionAlerte({ niveau: 70, periode: "2026-12-01" }, 100, "2026-12-01"), "alerte");
  assert.equal(decisionAlerte({ niveau: 100, periode: "2026-12-01" }, 90, "2026-12-01"), null);
  assert.equal(decisionAlerte({ niveau: 100, periode: "2026-12-01" }, 0, "2026-12-02"), "retour");
  assert.equal(decisionAlerte({ niveau: 90, periode: "2026-12-01" }, 0, "2026-12-02"), null);
});

test("quota ou paiement distingué d'une panne", () => {
  assert.ok(estQuota(429)); assert.ok(estQuota(402)); assert.ok(estQuota(null, "RESOURCE_EXHAUSTED"));
  assert.ok(!estQuota(500, "quota service down")); assert.ok(!estQuota(503, "high demand")); assert.ok(!estQuota(null, "fetch failed"));
});

test("rappels : 7 jours, 3 jours, 1 heure, puis à terme ; chacun une fois", () => {
  const m = new Date("2026-12-01T00:00:00Z"), dans = (h: number) => new Date(m.getTime() + h * 3_600_000);
  assert.equal(rappelAvant(dans(169), null, m), null); assert.equal(rappelAvant(dans(168), null, m), 168); assert.equal(rappelAvant(dans(100), 168, m), null);
  assert.equal(rappelAvant(dans(72), 168, m), 72); assert.equal(rappelAvant(dans(20), 72, m), null); assert.equal(rappelAvant(dans(1), 72, m), 1);
  assert.equal(rappelAvant(dans(0.5), 1, m), null); assert.equal(rappelAvant(dans(-1), 1, m), 0); assert.equal(rappelAvant(dans(-9), 0, m), null); assert.equal(rappelAvant(null, null, m), null);
});

test("épuisement estimé au rythme actuel", () => {
  const p = { ...bornesPeriode({ periode: "mois" }, new Date("2026-12-11T00:00:00Z")), plafond: 100 }, m = new Date("2026-12-11T00:00:00Z");
  assert.equal(epuisementEstime({ ...p, consomme: 50 }, m)!.toISOString(), "2026-12-21T00:00:00.000Z"); // 10 jours pour la moitié
  assert.equal(epuisementEstime({ ...p, consomme: 20 }, m), null); // rechargé avant
  assert.equal(epuisementEstime({ ...p, consomme: 4 }, m), null); assert.equal(epuisementEstime({ ...p, consomme: null }, m), null);
  assert.equal(epuisementEstime({ ...p, consomme: 120 }, m)!.getTime(), m.getTime());
  assert.equal(bornesPeriode({ periode: "mois" }, new Date("2026-12-31T23:00:00Z")).fin.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(bornesPeriode({ periode: "jour" }, m).fin.toISOString(), "2026-12-12T00:00:00.000Z");
});

test("feux, devises et catalogue", () => {
  const b = { configure: true, niveau: 0, epuise: false, appels: 0, echecs: 0, erreur: null, echeanceJours: null };
  assert.equal(feu(b), "vert"); assert.equal(feu({ ...b, configure: false }), "gris"); assert.equal(feu({ ...b, epuise: true }), "rouge");
  assert.equal(feu({ ...b, niveau: 70 }), "orange"); assert.equal(feu({ ...b, appels: 10, echecs: 6 }), "rouge"); assert.equal(feu({ ...b, echeanceJours: 5 }), "orange");
  assert.equal(enXaf(10, "USD", 600), 6000); assert.equal(enXaf(1000, "XAF", 600), 1000);
  assert.equal(new Set(SERVICES.map((s) => s.id)).size, SERVICES.length);
  assert.equal(periodeDe({ periode: "mois" }, new Date("2026-12-31T23:59:00Z")), "2026-12");
});
