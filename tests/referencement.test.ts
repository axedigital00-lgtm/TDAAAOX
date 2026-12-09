// Référencement des boutiques : plan du site, adresse canonique, lots IndexNow par hôte.
import { test } from "node:test";
import assert from "node:assert/strict";

// Comme en production (lu à l'import de lib/utils et lib/seo-boutique).
process.env.NEXT_PUBLIC_AXSO_DOMAIN = "axsoafrica.com";
process.env.NEXT_PUBLIC_SOUS_DOMAINES = "1";
process.env.NEXT_PUBLIC_APP_URL = "https://www.axsoafrica.com";
const seo = () => import("@/lib/seo-boutique");
const indexnow = () => import("@/lib/indexnow");

const jour = (j: number) => new Date(Date.UTC(2026, 11, j));
const kiosque = {
  slug: "kiosque", sousDomaineAt: jour(1), updatedAt: jour(2),
  themeConfig: { pagesPerso: {
    promo: { statut: "publiee", visibilite: "publique" },
    cachee: { statut: "publiee", visibilite: "lien" },
    brouillon: { statut: "brouillon", visibilite: "publique" },
    privee: { statut: "publiee", visibilite: "publique", seo: { noindex: true } },
  } },
};

test("plan du site : pages fixes, collections, pages perso indexables et produits avec images", async () => {
  const { urlsBoutique, xmlUrlset } = await seo();
  const urls = urlsBoutique(kiosque, {
    premierePage: true,
    collections: [{ slug: "ete", createdAt: jour(1) }],
    produits: [{ id: "p1", slug: "robe-wax", updatedAt: jour(5), images: ["/uploads/robe.webp", "https://cdn.x/robe2.webp"], nom: "Robe & wax" }],
  });
  assert.deepEqual(urls.map((u) => u.loc), [
    "https://kiosque.axsoafrica.com",
    "https://kiosque.axsoafrica.com/produits",
    "https://kiosque.axsoafrica.com/collections/ete",
    "https://kiosque.axsoafrica.com/p/promo",
    "https://kiosque.axsoafrica.com/a-propos",
    "https://kiosque.axsoafrica.com/contact",
    "https://kiosque.axsoafrica.com/produits/robe-wax",
  ]);
  assert.equal(urls[0].lastmod?.getTime(), jour(5).getTime(), "accueil daté du dernier produit modifié");
  assert.deepEqual(urls[6].images, ["https://www.axsoafrica.com/uploads/robe.webp", "https://cdn.x/robe2.webp"]);
  const x = xmlUrlset(urls);
  assert.match(x, /<image:image><image:loc>https:\/\/www\.axsoafrica\.com\/uploads\/robe\.webp<\/image:loc><image:title>Robe &amp; wax<\/image:title><\/image:image>/);
  assert.match(x, /<lastmod>2026-12-05T00:00:00.000Z<\/lastmod>/);
  // Pages suivantes : produits seulement.
  const p2 = urlsBoutique(kiosque, { premierePage: false, collections: [], produits: [{ id: "p9", slug: "", updatedAt: jour(3), images: [], nom: "X" }] });
  assert.deepEqual(p2.map((u) => u.loc), ["https://kiosque.axsoafrica.com/produits/p9"]);
});

test("adresse canonique : domaine perso actif > sous-domaine > www/nom ; noindex hors ligne ; description jamais vide", async () => {
  const { adresse, metaPageBoutique, descriptionBoutique } = await seo();
  assert.equal(adresse({ slug: "kiosque", sousDomaineAt: jour(1), customDomain: "kiosque.cm", domaineActifAt: jour(2) }, "/contact"), "https://kiosque.cm/contact");
  assert.equal(adresse({ slug: "kiosque", sousDomaineAt: jour(1), customDomain: "kiosque.cm", domaineActifAt: null }, "/contact"), "https://kiosque.axsoafrica.com/contact");
  assert.equal(adresse({ slug: "kiosque" }, "/contact"), "https://www.axsoafrica.com/kiosque/contact");
  const t = { slug: "kiosque", sousDomaineAt: jour(1), nomBoutique: "Kiosque", categorie: "Mode et Accessoires", adresse: "Douala", pays: "CM" };
  const m = metaPageBoutique({ ...t, statut: "active" }, "/produits", "Catalogue");
  assert.equal(m.alternates.canonical, "https://kiosque.axsoafrica.com/produits");
  assert.equal("robots" in m, false);
  assert.deepEqual((metaPageBoutique({ ...t, statut: "brouillon" }, "", "x") as any).robots, { index: false, follow: false });
  assert.equal(descriptionBoutique(t), "Kiosque : mode et accessoires à Douala, Cameroun. Commandez en ligne, paiement à la livraison ou par Mobile Money.");
  assert.equal(descriptionBoutique({ ...t, metaDescription: "<p>Pagnes **wax**</p>" }), "Pagnes wax");
});

test("IndexNow : un lot par hôte, 10 000 adresses au plus, https seulement", async () => {
  const { lotsParHote } = await indexnow();
  const beaucoup = Array.from({ length: 10_001 }, (_, i) => `https://kiosque.axsoafrica.com/produits/${i}`);
  const lots = lotsParHote([...beaucoup, "https://kiosque.cm/", "https://kiosque.cm/", "http://localhost:3000/kiosque", "pas une adresse"], "cle12345");
  assert.deepEqual(lots.map((l) => [l.host, l.urlList.length]), [["kiosque.axsoafrica.com", 10_000], ["kiosque.axsoafrica.com", 1], ["kiosque.cm", 1]]);
  assert.equal(lots[2].keyLocation, "https://kiosque.cm/cle12345.txt");
  assert.equal(lots[2].key, "cle12345");
});

test("IndexNow : pas deux fois la même adresse en moins de 10 minutes", async () => {
  const { nonEnvoyees } = await indexnow();
  const t0 = 1_000_000_000_000;
  assert.deepEqual(nonEnvoyees(["https://a.cm/1", "https://a.cm/1", "https://a.cm/2"], t0), ["https://a.cm/1", "https://a.cm/2"]);
  assert.deepEqual(nonEnvoyees(["https://a.cm/1"], t0 + 9 * 60_000), []);
  assert.deepEqual(nonEnvoyees(["https://a.cm/1"], t0 + 10 * 60_000), ["https://a.cm/1"]);
});

test("IndexNow : ce qu'une écriture signale", async () => {
  const { aSignaler } = await indexnow();
  const p = { id: "p1", tenantId: "t1", slug: "robe" };
  assert.equal(aSignaler("produit", "update", { where: { id: "p1" }, data: { stock: { decrement: 1 } } }, p), null, "une vente ne déclenche rien");
  assert.deepEqual(aSignaler("produit", "update", { where: { id: "p1" }, data: { prix: 5000 } }, p), { produitId: "p1", produit: { tenantId: "t1", id: "p1", slug: "robe" } });
  assert.deepEqual(aSignaler("produit", "update", { where: { id: "p1" }, data: { actif: false }, select: { id: true } }, { id: "p1" }), { produitId: "p1" }, "résultat partiel : relu ensuite");
  assert.ok(aSignaler("produit", "delete", { where: { id: "p1" } }, p));
  assert.equal(aSignaler("produit", "updateMany", { data: { prix: 1 } }, { count: 3 }), null);
  assert.equal(aSignaler("produit", "findMany", {}, []), null);
  assert.deepEqual(aSignaler("tenant", "update", { where: { id: "t1" }, data: { statut: "active" } }, { id: "t1" }), { boutique: { id: "t1" }, quoi: "tout" });
  assert.deepEqual(aSignaler("tenant", "update", { where: { id: "t1" }, data: { themeConfig: {} } }, { id: "t1" }), { boutique: { id: "t1" }, quoi: "pages" });
  assert.deepEqual(aSignaler("tenant", "updateMany", { where: { slug: "kiosque", sousDomaineAt: null }, data: { sousDomaineAt: jour(1) } }, { count: 1 }), { boutique: { slug: "kiosque" }, quoi: "tout" });
  assert.equal(aSignaler("tenant", "updateMany", { where: { slug: "kiosque" }, data: { sousDomaineAt: jour(1) } }, { count: 0 }), null);
  assert.equal(aSignaler("tenant", "update", { where: { id: "t1" }, data: { planType: "pro" } }, { id: "t1" }), null);
});
