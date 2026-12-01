// Services & quotas : paliers, alertes sans répétition, échéances, détection des refus.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SERVICES, decisionAlerte, enXaf, estQuota, feu, palier, periodeDe, rappelEcheance } from "@/lib/services-suivi/regles";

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

test("échéance : 7, 3, 1 puis le jour même, chacune une fois", () => {
  const m = new Date("2026-12-01T00:00:00Z"), dans = (j: number) => new Date(m.getTime() + j * 86_400_000);
  assert.equal(rappelEcheance(dans(8), null, m), null); assert.equal(rappelEcheance(dans(7), null, m), 7); assert.equal(rappelEcheance(dans(6), 7, m), null);
  assert.equal(rappelEcheance(dans(3), 7, m), 3); assert.equal(rappelEcheance(dans(0), 1, m), 0); assert.equal(rappelEcheance(dans(-5), 0, m), null); assert.equal(rappelEcheance(null, null, m), null);
});

test("feux, devises et catalogue", () => {
  const b = { configure: true, niveau: 0, epuise: false, appels: 0, echecs: 0, erreur: null, echeanceJours: null };
  assert.equal(feu(b), "vert"); assert.equal(feu({ ...b, configure: false }), "gris"); assert.equal(feu({ ...b, epuise: true }), "rouge");
  assert.equal(feu({ ...b, niveau: 70 }), "orange"); assert.equal(feu({ ...b, appels: 10, echecs: 6 }), "rouge"); assert.equal(feu({ ...b, echeanceJours: 5 }), "orange");
  assert.equal(enXaf(10, "USD", 600), 6000); assert.equal(enXaf(1000, "XAF", 600), 1000);
  assert.equal(new Set(SERVICES.map((s) => s.id)).size, SERVICES.length);
  assert.equal(periodeDe({ periode: "mois" }, new Date("2026-12-31T23:59:00Z")), "2026-12");
});
