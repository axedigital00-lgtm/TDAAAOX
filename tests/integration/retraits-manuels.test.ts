// RETRAITS ET COMMISSIONS VALIDÉS PAR AXSO — tests d'intégration sur la base LOCALE (`npm run test:integration`).
// Prouvé ici : un retrait débite le wallet et reste « en attente » sans transfert automatique ;
// le numéro prend l'indicatif du pays de la boutique (invalide → refusé, rien débité) ;
// « payé » clôt et prévient ; « refusé » recrédite ; un ancien retrait avec référence se clôt aussi. Retraits d'affiliés :
// seules les commissions disponibles partent, refusé → de nouveau disponibles.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cloturerRetraitManuel, initierRetrait } from "@/lib/wallet";
import { cloturerRetraitAffilie, demanderRetraitAffilie } from "@/lib/affiliation";

const url = process.env.DATABASE_URL ?? "";
if (!/@localhost[/:]|host=\/var\/run/.test(url)) throw new Error("Tests d'intégration : DATABASE_URL doit pointer sur la base locale.");
delete process.env.RESEND_API_KEY; // jamais de vrai e-mail depuis un test

const X = `zzret${randomBytes(3).toString("hex")}`;
let tenantId = "";

before(async () => {
  tenantId = (await prisma.tenant.create({ data: { slug: X, nomBoutique: `Boutique ${X}`, categorie: "mode", pays: "CM", whatsapp: "+237600000000", email: `${X}@exemple.test`, planType: "palier2", planExpiresAt: new Date(Date.now() + 30 * 86_400_000), statut: "active" } })).id;
  await prisma.wallet.create({ data: { tenantId, devise: "XAF", solde: 10000 } });
});

after(async () => {
  for (let passe = 0; passe < 3; passe++) {
    await prisma.walletTransaction.deleteMany({ where: { wallet: { tenantId } } }).catch(() => {});
    for (const m of Prisma.dmmf.datamodel.models) {
      if (!m.fields.some((f) => f.name === "tenantId")) continue;
      await (prisma as any)[m.name[0].toLowerCase() + m.name.slice(1)]?.deleteMany({ where: { tenantId } }).catch(() => {});
    }
  }
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
  await prisma.$disconnect();
});

const solde = async () => (await prisma.wallet.findUniqueOrThrow({ where: { tenantId } })).solde;

test("Retrait : en attente sans transfert, puis payé (marchand prévenu) ou refusé (recrédité)", async () => {
  const r1 = await initierRetrait({ tenantId, montant: 3000, devise: "XAF", methode: "mobile_money", destinataire: "677123456", operateur: "MTN" });
  assert.equal(r1.statut, "en_attente");
  assert.equal(r1.reference, null, "aucun transfert automatique tenté");
  assert.equal(r1.destinataire, "+237677123456", "indicatif du pays de la boutique");
  assert.equal(await solde(), 7000);

  await cloturerRetraitManuel(r1.id, true);
  assert.equal((await prisma.retrait.findUniqueOrThrow({ where: { id: r1.id } })).statut, "complete");
  assert.ok(await prisma.notificationMarchand.findFirst({ where: { tenantId, type: "retrait_paye" } }));

  const r2 = await initierRetrait({ tenantId, montant: 2000, devise: "XAF", methode: "mobile_money", destinataire: "699123456", operateur: "Orange" });
  assert.equal(await solde(), 5000);
  await cloturerRetraitManuel(r2.id, false);
  assert.equal(await solde(), 7000, "recrédité");
  assert.ok(await prisma.notificationMarchand.findFirst({ where: { tenantId, type: "retrait_refuse" } }));
  await assert.rejects(cloturerRetraitManuel(r2.id, true), /déjà traité/);

  // Ancien retrait lancé automatiquement (référence, « traitement ») : clôturé à la main lui aussi.
  const ancien = await prisma.retrait.create({ data: { tenantId, montant: 1000, devise: "XAF", methode: "mobile_money", destinataire: "+237677123456", statut: "traitement", reference: `ANCIEN-${X}` } as any });
  await cloturerRetraitManuel(ancien.id, true);
  assert.equal((await prisma.retrait.findUniqueOrThrow({ where: { id: ancien.id } })).statut, "complete");

  // Confié à pawaPay (payoutId) ou en attente de solde pawaPay : jamais clôturé à la main (anti double paiement).
  const walletId = (await prisma.wallet.findUniqueOrThrow({ where: { tenantId } })).id;
  for (const data of [{ statut: "attente_solde" }, { statut: "traitement", payoutId: `p-${X}` }]) {
    const auto = await prisma.retrait.create({ data: { walletId, tenantId, montant: 1000, devise: "XAF", methode: "mobile_money", destinataire: "+237677123456", ...data } });
    await assert.rejects(cloturerRetraitManuel(auto.id, true), /automatiquement/);
    assert.equal((await prisma.retrait.findUniqueOrThrow({ where: { id: auto.id } })).statut, data.statut);
  }
});

test("Numéro invalide pour le pays de la boutique : refusé avant tout débit", async () => {
  const avant = await solde();
  await assert.rejects(initierRetrait({ tenantId, montant: 1000, devise: "XAF", methode: "mobile_money", destinataire: "12 34", operateur: "MTN" }), /invalide/);
  assert.equal(await solde(), avant);
});

test("Retrait d'affilié : disponible seulement, payé ou refusé (commissions de nouveau disponibles)", async () => {
  const user = await prisma.user.create({ data: { email: `aff-${X}@exemple.test`, name: `Aff ${X}`, role: "affilie" } });
  try {
    const affilie = await prisma.affilie.create({ data: { tenantId, userId: user.id, nom: `Aff ${X}`, email: user.email!, codeParrainage: `C${X}`, statut: "actif" } });
    let n = 0;
    const vente = async (livreeIlYa: number | null) => {
      const c = await prisma.commande.create({ data: { tenantId, numero: `${X}-${++n}`, clientNom: "Client", clientTelephone: "+237611111111", adresseLivraison: "", ville: "", pays: "CM", montantSousTotal: 15000, methodePaiement: "mobilemoney", montantTotal: 15000, devise: "XAF", paiementStatut: "completed", statut: livreeIlYa == null ? "confirmee" : "livree", livreeAt: livreeIlYa == null ? null : new Date(Date.now() - livreeIlYa * 3600_000) } as any });
      return prisma.commissionAffilie.create({ data: { tenantId, affilieId: affilie.id, commandeId: c.id, montantCommission: 1500, devise: "XAF" } });
    };
    const dispo = await vente(72);   // livrée il y a 3 jours : disponible
    const recente = await vente(10); // livrée il y a 10 h : séquestre en cours
    await vente(null);               // pas encore livrée

    await assert.rejects(demanderRetraitAffilie({ userId: user.id, devise: "XAF", telephone: "12 34" }), /invalide/);
    const r1 = await demanderRetraitAffilie({ userId: user.id, devise: "XAF", telephone: "699 12 34 56" });
    assert.equal(r1.montant, 1500);
    assert.equal(r1.statut, "en_attente");
    assert.equal(r1.destinataire, "+237699123456");
    assert.equal((await prisma.commissionAffilie.findUniqueOrThrow({ where: { id: recente.id } })).retraitId, null, "séquestre non retiré");
    await assert.rejects(demanderRetraitAffilie({ userId: user.id, devise: "XAF", telephone: "699123456" }), /Minimum/);

    await cloturerRetraitAffilie(r1.id, false);
    assert.equal((await prisma.commissionAffilie.findUniqueOrThrow({ where: { id: dispo.id } })).retraitId, null, "de nouveau disponible");
    await assert.rejects(cloturerRetraitAffilie(r1.id, true), /déjà traité/);

    const r2 = await demanderRetraitAffilie({ userId: user.id, devise: "XAF", telephone: "699123456" });
    await cloturerRetraitAffilie(r2.id, true);
    assert.equal((await prisma.retraitAffilie.findUniqueOrThrow({ where: { id: r2.id } })).statut, "complete");
    assert.equal((await prisma.commissionAffilie.findUniqueOrThrow({ where: { id: dispo.id } })).statut, "payee");
  } finally {
    await prisma.retraitAffilie.deleteMany({ where: { userId: user.id } });
    await prisma.commissionAffilie.deleteMany({ where: { tenantId } });
    await prisma.affilie.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
