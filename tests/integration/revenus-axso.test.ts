// REVENUS — tests d'intégration sur la base LOCALE (`npm run test:integration`).
// Chaque paiement confirmé doit arriver au bon endroit, au franc près : part du marchand, commission Axso
// (table Commission + portefeuille plateforme), commission d'affilié, abonnement, coins ; puis un remboursement
// doit tout défaire. Le Command Center est relu à la fin : ce sont ces chiffres que voit l'admin.
// Réseau simulé : seul le remboursement pawaPay répond, tout autre hôte échoue.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appliquerDepot } from "@/lib/paiements/abonnement";
import { appliquerAchat } from "@/lib/ia/achats";
import { rembourserCommande } from "@/lib/remboursement";
import { getPlatformTenantId } from "@/lib/wallet";
import { totalCommissionsXAF } from "@/lib/finances-admin";
import { refusVenteNumerique } from "@/lib/livraison-numerique";
import { chiffreAffaires, commissionPrelevee } from "@/lib/ventes";

const url = process.env.DATABASE_URL ?? "";
if (!/@localhost[/:]|host=\/var\/run/.test(url)) throw new Error("Tests d'intégration : DATABASE_URL doit pointer sur la base locale.");
Object.assign(process.env, { RESEND_API_KEY: "", PAWAPAY_API_TOKEN: "jeton-de-test", PAWAPAY_API_URL: "https://pawapay.test", AUTH_SECRET: "secret-de-test" });
const vraiFetch = globalThis.fetch;
globalThis.fetch = (async (e: any) => {
  const u = new URL(typeof e === "string" ? e : e.url ?? e);
  if (u.hostname === "pawapay.test" && u.pathname === "/v2/refunds") return new Response(JSON.stringify({ status: "ACCEPTED" }), { headers: { "content-type": "application/json" } });
  throw new Error(`Réseau interdit en test : ${u.hostname}`);
}) as typeof fetch;

const X = `rv${randomBytes(4).toString("hex")}`;
const id: Record<string, string> = {};
const paye = (montant: number, devise = "XAF") => ({ etat: "paye" as const, montant, devise, reference: "OP" }) as any;
const wallet = (tenantId: string) => prisma.wallet.findUnique({ where: { tenantId } }).then((w) => ({ solde: w?.solde ?? 0, recu: w?.totalRecu ?? 0, com: w?.totalCommission ?? 0 }));

async function vendre(p: { produit: string; prix: number; qte?: number; livraison?: number; reduction?: number; taux: number; affiliation?: string }) {
  const sousTotal = p.prix * (p.qte ?? 1), total = sousTotal - (p.reduction ?? 0) + (p.livraison ?? 0);
  const c = await prisma.commande.create({ data: {
    numero: `${X}-${randomBytes(3).toString("hex")}`, tenantId: id.tenant, clientNom: "Awa", clientTelephone: "+237600000001", adresseLivraison: "—", ville: "Douala", pays: "CM",
    montantSousTotal: sousTotal, montantReduction: p.reduction ?? 0, montantLivraison: p.livraison ?? 0, montantTotal: total, devise: "XAF", methodePaiement: "pawapay", tauxCommission: p.taux, codeAffiliation: p.affiliation,
    lignes: { create: [{ produitId: p.produit, nom: "P", prix: p.prix, quantite: p.qte ?? 1 }] },
  } });
  const depot = randomUUID();
  await prisma.paiementPawapay.create({ data: { id: depot, type: "commande", tenantId: id.tenant, commandeId: c.id, montant: total, devise: "XAF", pays: "CMR" } });
  await Promise.all([appliquerDepot(depot, paye(total)), appliquerDepot(depot, paye(total))]); // rappel en double
  return c.id;
}

before(async () => {
  id.plateforme = await getPlatformTenantId();
  const t = await prisma.tenant.create({ data: { slug: X, nomBoutique: X, categorie: "mode", pays: "CM", whatsapp: "", email: `${X}@exemple.test`, statut: "active" } });
  id.tenant = t.id;
  const u = await prisma.user.create({ data: { email: `${X}@exemple.test`, tenantId: t.id } });
  id.user = u.id;
  await prisma.proprietaireBoutique.create({ data: { userId: u.id, tenantId: t.id } });
  id.physique = (await prisma.produit.create({ data: { tenantId: t.id, nom: "Sac", slug: `sac-${X}`, prix: 80000, type: "physique", stock: 100, affiliationActive: true } })).id;
  id.digital = (await prisma.produit.create({ data: { tenantId: t.id, nom: "Ebook", slug: `ebook-${X}`, prix: 10000, type: "fichier", stock: 999 } })).id;
  const prog = await prisma.programmeAffiliation.create({ data: { tenantId: t.id, nom: "Programme", actif: true, valeurCommission: 15 } });
  await prisma.affilie.create({ data: { tenantId: t.id, programmeId: prog.id, nom: "Kofi", email: `kofi-${X}@exemple.test`, codeParrainage: X.toUpperCase(), statut: "actif" } });
});

test("produit numérique sans fichier : vente refusée, acceptée dès que le fichier est là", async () => {
  assert.match((await refusVenteNumerique([id.digital])) ?? "", /pas encore disponible/);
  await prisma.produitFichier.create({ data: { produitId: id.digital, fichiers: { create: { nom: "ebook.pdf", url: "https://exemple.test/ebook.pdf" } } } });
  assert.equal(await refusVenteNumerique([id.digital]), null);
});

test("une vente physique et une vente numérique : marchand, Axso et CA au franc près", async () => {
  const avant = await wallet(id.plateforme);
  // 80 000 F + 10 % payés par le client, livraison 2 000 F : le marchand touche 82 000, Axso 8 000.
  id.cPhysique = await vendre({ produit: id.physique, prix: 88000, livraison: 2000, taux: 0.1 });
  // 10 000 F payés : 1 300 pour Axso, 8 700 pour le marchand.
  id.cDigital = await vendre({ produit: id.digital, prix: 10000, taux: 0 });

  assert.deepEqual(await wallet(id.tenant), { solde: 90700, recu: 90700, com: 9300 });
  const apres = await wallet(id.plateforme);
  assert.deepEqual([apres.solde - avant.solde, apres.com - avant.com], [9300, 9300]);
  const com = await prisma.commission.findMany({ where: { tenantId: id.tenant }, orderBy: { montantCommission: "desc" } });
  assert.deepEqual(com.map((c) => [c.montantCommande, c.montantCommission, c.montantMarchand, c.taux, c.statut]), [[90000, 8000, 82000, 0.1, "captured"], [10000, 1300, 8700, 0.13, "captured"]]);
  assert.equal(await totalCommissionsXAF({ tenantId: id.tenant, statut: "captured" }), 9300);
  // CA = prix du marchand : ni livraison, ni majoration ; le numérique compte pour son prix entier.
  assert.deepEqual(await chiffreAffaires({ tenantId: id.tenant }), { ca: 90000, nb: 2 });
  assert.equal(await commissionPrelevee({ tenantId: id.tenant }), 1300);
  assert.equal((await prisma.produit.findUnique({ where: { id: id.digital } }))?.ventes, 1);
});

test("vente apportée par un affilié : 15 % du prix du vendeur, pris sur sa part", async () => {
  const avant = await wallet(id.tenant);
  id.cAffilie = await vendre({ produit: id.physique, prix: 88000, taux: 0.1, affiliation: X.toUpperCase() });
  assert.equal((await wallet(id.tenant)).solde - avant.solde, 68000);
  const c = await prisma.commissionAffilie.findUnique({ where: { commandeId: id.cAffilie } });
  assert.deepEqual([c?.montantCommission, c?.statut], [12000, "pending"]);
  assert.equal(await commissionPrelevee({ tenantId: id.tenant }), 13300);
});

test("abonnement et coins : encaissés une seule fois dans le portefeuille Axso", async () => {
  const avant = await wallet(id.plateforme);
  const abo = randomUUID(), achat = randomUUID();
  await prisma.paiementPawapay.create({ data: { id: abo, tenantId: id.tenant, userId: id.user, plan: "palier1", jours: 30, montant: 6000, devise: "XAF", pays: "CMR" } });
  await appliquerDepot(abo, paye(6000)); await appliquerDepot(abo, paye(6000));
  await prisma.achatCoins.create({ data: { id: achat, tenantId: id.tenant, userId: id.user, pack: "p30", coins: 30, montant: 5400, devise: "XAF", prestataire: "mobile_money" } });
  await appliquerAchat(achat, paye(5400)); await appliquerAchat(achat, paye(5400));
  const apres = await wallet(id.plateforme);
  assert.deepEqual([apres.solde - avant.solde, apres.com - avant.com], [11400, 0]);
  const l = await prisma.walletTransaction.findMany({ where: { reference: { contains: `-${id.tenant}-` } }, orderBy: { montant: "desc" } });
  assert.deepEqual(l.map((x) => [x.reference!.split("-")[0], x.montant, x.description.startsWith("Abonnement")]), [["SUB", 6000, true], ["COINS", 5400, false]]);
});

test("remboursement : marchand, Axso, affilié et CA reviennent en arrière", async () => {
  const pAvant = await wallet(id.plateforme);
  const r = await rembourserCommande({ commandeId: id.cAffilie, tenantId: id.tenant, motif: "test", restock: true });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(await wallet(id.tenant), { solde: 90700, recu: 90700, com: 9300 });
  const p = await wallet(id.plateforme);
  assert.deepEqual([pAvant.solde - p.solde, pAvant.com - p.com], [8000, 8000]);
  assert.equal((await prisma.commission.findUnique({ where: { commandeId: id.cAffilie } }))?.statut, "remboursee");
  assert.equal((await prisma.commissionAffilie.findUnique({ where: { commandeId: id.cAffilie } }))?.statut, "rejetee");
  assert.deepEqual(await chiffreAffaires({ tenantId: id.tenant }), { ca: 90000, nb: 2 });
  assert.equal(await totalCommissionsXAF({ tenantId: id.tenant, statut: "captured" }), 9300);
});

after(async () => {
  await new Promise((r) => setTimeout(r, 500)); // notifications et factures différées
  globalThis.fetch = vraiFetch;
  if (id.tenant) {
    const boutique = { tenantId: id.tenant };
    const commandes = (await prisma.commande.findMany({ where: boutique, select: { id: true } })).map((c) => c.id);
    // Portefeuille plateforme : rendre exactement ce que le test y a mis.
    const tx = await prisma.walletTransaction.findMany({ where: { wallet: { tenantId: id.plateforme }, OR: [{ commandeId: { in: commandes } }, { reference: { contains: `-${id.tenant}-` } }] } });
    const total = tx.reduce((s, t) => s + t.montant, 0), com = tx.filter((t) => t.type === "COMMISSION").reduce((s, t) => s + t.montant, 0);
    const avoirs = tx.filter((t) => t.type !== "COMMISSION" && t.montant < 0).reduce((s, t) => s + t.montant, 0);
    await prisma.wallet.updateMany({ where: { tenantId: id.plateforme }, data: { solde: { decrement: total }, totalRecu: { decrement: total }, totalCommission: { decrement: com + avoirs } } });
    await prisma.walletTransaction.deleteMany({ where: { OR: [{ id: { in: tx.map((t) => t.id) } }, { wallet: boutique }] } });
    await prisma.fichierNumerique.deleteMany({ where: { produitFichier: { produit: boutique } } });
    await prisma.produitFichier.deleteMany({ where: { produit: boutique } });
    await prisma.ligneCommande.deleteMany({ where: { commandeId: { in: commandes } } });
    for (let passe = 0; passe < 3; passe++) for (const m of Prisma.dmmf.datamodel.models) if (m.fields.some((f) => f.name === "tenantId"))
      await (prisma as any)[m.name[0].toLowerCase() + m.name.slice(1)].deleteMany({ where: boutique }).catch(() => {});
    await prisma.tenant.delete({ where: { id: id.tenant } });
  }
  await prisma.$disconnect();
});
