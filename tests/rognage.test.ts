// Rognage carré : cadre toujours rempli, carré source toujours dans l'image.
import { test } from "node:test";
import assert from "node:assert/strict";
import { borner, echelleBase, zoneSource, ZOOM_MAX } from "@/lib/rognage";

test("zoom 1, centré : le plus grand carré au milieu", () => {
  assert.equal(echelleBase(2000, 1000, 300), 0.3);
  assert.deepEqual(zoneSource({ x: 0, y: 0, zoom: 1 }, 2000, 1000, 300), { sx: 500, sy: 0, cote: 1000 });
  assert.deepEqual(zoneSource({ x: 0, y: 0, zoom: 1 }, 800, 1200, 400), { sx: 0, sy: 200, cote: 800 });
});

test("tirer trop loin s'arrête au bord, dans les deux sens", () => {
  assert.equal(zoneSource({ x: 9999, y: 9999, zoom: 1 }, 2000, 1000, 300).sx, 0);
  assert.equal(zoneSource({ x: -9999, y: 0, zoom: 1 }, 2000, 1000, 300).sx, 1000);
  assert.deepEqual(borner({ x: 50, y: 50, zoom: 1 }, 500, 500, 300), { x: 0, y: 0, zoom: 1 });
});

test("zoom borné ; le carré reste dans l'image pour tous les cas", () => {
  assert.equal(borner({ x: 0, y: 0, zoom: 99 }, 100, 100, 300).zoom, ZOOM_MAX);
  assert.equal(borner({ x: 0, y: 0, zoom: 0.1 }, 100, 100, 300).zoom, 1);
  for (const [l, h] of [[4000, 300], [300, 4000], [777, 1234]]) for (const zoom of [1, 1.7, 4]) for (const x of [-5000, -13, 0, 400]) for (const y of [-900, 0, 77]) {
    const z = zoneSource({ x, y, zoom }, l, h, 321);
    assert.ok(z.sx >= -1e-6 && z.sy >= -1e-6 && z.sx + z.cote <= l + 1e-6 && z.sy + z.cote <= h + 1e-6, JSON.stringify({ l, h, zoom, x, y, z }));
  }
});
