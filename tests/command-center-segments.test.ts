// Command Center : un seul segment par marchand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOM_SEGMENT, SEGMENTS, segmentDe } from "@/lib/command-center/segments";

const s = (commandes30: number, joursInactif: number) => ({ commandes30, joursInactif });

test("segments", () => {
  assert.equal(segmentDe({ actif: false, nbProduits: 0 }, s(0, 2)), "inscrit");
  assert.equal(segmentDe({ actif: true, nbProduits: 0 }, s(0, 2)), "inscrit");
  assert.equal(segmentDe({ actif: false, nbProduits: 3 }, s(0, 2)), "preparation");
  assert.equal(segmentDe({ actif: true, nbProduits: 3 }, s(0, 30)), "actif");
  assert.equal(segmentDe({ actif: true, nbProduits: 3 }, s(0, 31)), "inactif");
  assert.equal(segmentDe({ actif: true, nbProduits: 3 }, s(1, 0)), "vend");
  assert.equal(segmentDe({ actif: false, nbProduits: 3, suspendu: true }, s(9, 0)), "suspendu");
  for (const x of SEGMENTS) assert.ok(NOM_SEGMENT[x]);
});
