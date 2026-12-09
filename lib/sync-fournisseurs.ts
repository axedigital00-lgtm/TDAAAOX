// Synchronisation des produits dropshipping avec leurs fournisseurs (prix et stock réels).
// Sources : CJdropshipping (API, lib/fournisseurs/cj.ts), flux CSV/Excel relu à chaque
// passage, ou fichier importé à la main. Les décisions viennent de lib/fournisseurs/regles.ts :
// le prix de vente n'est JAMAIS réécrit sans accord, sauf si le marchand a activé le prix
// automatique du fournisseur (et jamais pour un prix fixé dans AXSO Sourcing).
// Appelée par la tâche planifiée (toutes les boutiques, par petits lots repris au passage
// suivant), par le bouton « Synchroniser » de la fiche fournisseur et par Stella.
import type { Fournisseur } from "@prisma/client";
import { prisma } from "./prisma";
import { tauxDuJour } from "./taux-change";
import { chiffrer, dechiffrer } from "./chiffrement";
import { lireTableur } from "./excel";
import { notifierMarchand } from "./notifications-marchand";
import { connecteurCJ, type JetonsCJ } from "./fournisseurs/cj";
import {
  convertirCout, deciderChangement, lignesPrixFournisseur, lirePaliers, marge,
  type Decision, type Offre, type ReglesSynchro,
} from "./fournisseurs/regles";

const RELECTURE_MS = 6 * 3600_000; // un produit (ou un flux) est relu au plus toutes les 6 h
const APPELS_CJ_PAR_PASSAGE = 20; // 1 appel/s chez CJ : ~22 s par passage au plus
const BUDGET_MS = 25_000; // au-delà, la suite attend le passage suivant (temps limité sur Workers)
const MAX_OCTETS_FLUX = 5 * 1024 * 1024;
export const LIEN_CHANGEMENTS = "/dashboard/sourcing/fournisseurs/changements";

export type SourceOffres = "cj" | "flux" | "fichier";
type OffreBrute = Omit<Offre, "devise">;

export function reglesFournisseur(f: Fournisseur): ReglesSynchro {
  return {
    margeMode: f.margeMode === "fixe" ? "fixe" : "pourcentage",
    margeAuto: f.margeAuto,
    margeFixe: f.margeFixe,
    paliers: lirePaliers(f.paliersPrix),
    arrondiPrix: f.arrondiPrix,
    prixBarrePct: f.prixBarrePct,
    prixAuto: f.prixAuto,
    stockAuto: f.stockAuto,
    actionRupture: f.actionRupture === "masquer" || f.actionRupture === "prevenir" ? f.actionRupture : "stock0",
    margeMin: f.margeMin,
  };
}

interface Contexte { devise: string; taux: Record<string, number> }
async function contexte(tenantId: string): Promise<Contexte> {
  const [tenant, taux] = await Promise.all([prisma.tenant.findUnique({ where: { id: tenantId }, select: { devise: true } }), tauxDuJour()]);
  return { devise: tenant?.devise ?? "XAF", taux };
}

const SELECT_PRODUIT = { id: true, nom: true, sku: true, prix: true, prixCompare: true, actif: true, prixFournisseur: true, stockFournisseur: true, pauseFournisseur: true, refFournisseur: true } as const;
type ProduitLie = { id: string; nom: string; sku: string | null; prix: number; prixCompare: number | null; actif: boolean; prixFournisseur: number | null; stockFournisseur: number | null; pauseFournisseur: string | null; refFournisseur: string | null };
export interface Ligne { produit: ProduitLie; ref: string; cout: number; stock: number | null; decision: Decision }

/** Rapproche les offres des produits du fournisseur (refFournisseur, sinon SKU) et décide pour chacun — sans rien écrire. */
async function preparer(f: Fournisseur, offres: Offre[], ctx: Contexte) {
  const parRef = new Map(offres.map((o) => [o.ref, o]));
  const refs = [...parRef.keys()];
  const produits: ProduitLie[] = refs.length ? await prisma.produit.findMany({
    where: { tenantId: f.tenantId, fournisseurId: f.id, OR: [{ refFournisseur: { in: refs } }, { refFournisseur: null, sku: { in: refs } }] },
    select: SELECT_PRODUIT,
  }) : [];
  // Prix fixé dans AXSO Sourcing (coût réel + palier psychologique) : jamais recalculé automatiquement.
  const proteges = new Set((await prisma.produitSource.findMany({ where: { tenantId: f.tenantId, produitId: { in: produits.map((p) => p.id) } }, select: { produitId: true } })).map((s) => s.produitId));
  const regles = reglesFournisseur(f);
  const lignes: Ligne[] = [];
  const erreurs: string[] = [];
  const vues = new Set<string>();
  for (const p of produits) {
    const ref = (p.refFournisseur ?? p.sku)!;
    const o = parRef.get(ref)!;
    vues.add(ref);
    const cout = convertirCout(o.cout, o.devise, ctx.devise, ctx.taux);
    if (cout === null) { erreurs.push(`${p.nom} : taux de change ${o.devise} → ${ctx.devise} inconnu.`); continue; }
    lignes.push({ produit: p, ref, cout, stock: o.stock, decision: deciderChangement({ ...p, protege: proteges.has(p.id) }, regles, cout, o.stock) });
  }
  return { lignes, erreurs, inconnues: refs.filter((r) => !vues.has(r)) };
}

const fmt = (n: number, devise: string) => `${Math.round(n).toLocaleString("fr-FR")} ${devise}`;
const pct = (m: number) => (Number.isFinite(m) ? `${Math.round(m * 100)} %` : "nulle");

/** Écrit les décisions, garde l'historique et prévient le marchand (une notification par fournisseur et par passage). */
async function appliquerLignes(f: Fournisseur, lignes: Ligne[], source: SourceOffres, devise: string) {
  const bilan = { analyses: lignes.length, appliques: 0, enAttente: 0, pauses: 0 };
  const alertes: string[] = [];
  const maintenant = new Date();
  for (const { produit: p, cout, stock, decision: d } of lignes) {
    if (Object.keys(d.maj).length) await prisma.produit.update({ where: { id: p.id }, data: d.maj });
    // Un nouveau coût rend caduque la proposition précédente encore en attente.
    if (d.coutChange) await prisma.changementCoutFournisseur.updateMany({ where: { produitId: p.id, statut: "en_attente" }, data: { statut: "remplace", traiteLe: maintenant } });
    if (d.statut) {
      await prisma.changementCoutFournisseur.create({ data: {
        tenantId: f.tenantId, fournisseurId: f.id, produitId: p.id, source,
        ancienCout: p.prixFournisseur, nouveauCout: cout, ancienStock: p.stockFournisseur, nouveauStock: stock,
        prixActuel: p.prix, prixPropose: d.prixPropose, prixComparePropose: d.prixComparePropose,
        marge: Number.isFinite(d.margeActuelle) ? d.margeActuelle : -1,
        statut: d.statut, traiteLe: d.statut === "applique" ? maintenant : null,
      } });
    }
    if (d.statut === "applique") bilan.appliques++;
    if (d.statut === "en_attente") bilan.enAttente++;
    if (d.maj.pauseFournisseur) bilan.pauses++;
    const coutTxt = p.prixFournisseur !== null && d.coutChange ? `coût ${fmt(p.prixFournisseur, devise)} → ${fmt(cout, devise)}` : `coût ${fmt(cout, devise)}`;
    if (d.alerte === "cout") alertes.push(`${p.nom} : ${coutTxt}, marge ${pct(d.margeActuelle)} au prix actuel (${fmt(p.prix, devise)}). Prix conseillé : ${fmt(d.prixPropose, devise)}.`);
    if (d.alerte === "marge") alertes.push(`${p.nom} mis en pause : ${coutTxt}, marge ${pct(marge(d.maj.prix ?? p.prix, cout))} sous le minimum de ${pct(f.margeMin)}. Il n'est plus en vente tant que la marge reste sous ce seuil.`);
    if (d.alerte === "rupture") alertes.push(`${p.nom} : rupture chez ${f.nom}${d.maj.pauseFournisseur === "rupture" ? " — produit masqué" : f.actionRupture === "stock0" ? " — stock mis à 0" : ""}.`);
    if (d.alerte === "retour") alertes.push(`${p.nom} : de nouveau en stock chez ${f.nom} (${stock})${d.maj.actif ? " — produit remis en vente" : ""}.`);
  }
  if (alertes.length) {
    await notifierMarchand({
      tenantId: f.tenantId, type: "fournisseur_prix", lien: LIEN_CHANGEMENTS,
      titre: `${f.nom} : ${alertes.length} changement(s) à vérifier`,
      message: alertes.slice(0, 3).join("\n") + (alertes.length > 3 ? `\n… et ${alertes.length - 3} autre(s).` : "") + (bilan.enAttente ? "\nAppliquez les nouveaux prix depuis Fournisseurs › Changements de prix." : ""),
    });
  }
  return bilan;
}

/** Connecteur CJ du fournisseur ; les jetons renouvelés sont enregistrés chiffrés. */
export function lecteurCJ(f: Pick<Fournisseur, "id" | "cjCle" | "cjJetons">) {
  const cle = f.cjCle ? dechiffrer(f.cjCle) : null;
  if (!cle) throw Object.assign(new Error("Clé API CJdropshipping absente ou illisible : reconnectez le compte CJ."), { status: 400 });
  let jetons: JetonsCJ | null = null;
  try { jetons = f.cjJetons ? JSON.parse(dechiffrer(f.cjJetons) ?? "null") : null; } catch { /* jetons illisibles : redemandés */ }
  return connecteurCJ(cle, jetons, {
    surJetons: async (j) => { await prisma.fournisseur.update({ where: { id: f.id }, data: { cjJetons: chiffrer(JSON.stringify(j)) } }); },
  });
}

/** Lit un flux de prix (CSV ou Excel en https), ex. un Google Sheets publié en CSV. */
export async function lireFlux(url: string): Promise<OffreBrute[]> {
  if (!/^https:\/\//i.test(url)) throw Object.assign(new Error("Le lien du flux doit commencer par https://"), { status: 400 });
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!r?.ok) throw Object.assign(new Error(`Flux injoignable${r ? ` (HTTP ${r.status})` : ""}.`), { status: 400 });
  if (Number(r.headers.get("content-length")) > MAX_OCTETS_FLUX) throw Object.assign(new Error("Flux trop lourd (5 Mo maximum)."), { status: 400 });
  const octets = new Uint8Array(await r.arrayBuffer());
  if (octets.length > MAX_OCTETS_FLUX) throw Object.assign(new Error("Flux trop lourd (5 Mo maximum)."), { status: 400 });
  const excel = /\.xlsx(\?|$)/i.test(url) || /spreadsheetml/.test(r.headers.get("content-type") ?? "");
  const { offres, erreurs } = lignesPrixFournisseur(await lireTableur(excel ? "flux.xlsx" : "flux.csv", octets));
  if (!offres.length) throw Object.assign(new Error(erreurs[0] ?? "Flux vide."), { status: 400 });
  return offres;
}

async function fournisseurDe(tenantId: string, fournisseurId: string) {
  const f = await prisma.fournisseur.findFirst({ where: { id: fournisseurId, tenantId } });
  if (!f) throw Object.assign(new Error("Fournisseur introuvable"), { status: 404 });
  return f;
}

/** Aperçu d'un import de prix (fichier) : ce qui changerait, sans rien écrire. */
export async function apercuImport(tenantId: string, fournisseurId: string, offres: OffreBrute[]) {
  const f = await fournisseurDe(tenantId, fournisseurId);
  const ctx = await contexte(tenantId);
  const { lignes, erreurs, inconnues } = await preparer(f, offres.map((o) => ({ ...o, devise: f.deviseCout ?? ctx.devise })), ctx);
  return {
    devise: ctx.devise, erreurs, inconnues,
    lignes: lignes.map(({ produit: p, ref, cout, stock, decision: d }) => ({
      produitId: p.id, nom: p.nom, ref, ancienCout: p.prixFournisseur, nouveauCout: cout, stock, prixActuel: p.prix,
      prixPropose: d.prixPropose, marge: Number.isFinite(d.margeActuelle) ? d.margeActuelle : -1, statut: d.statut,
      prixApplique: d.maj.prix ?? null, pause: d.maj.pauseFournisseur ?? null,
    })),
  };
}

/** Import de prix confirmé par le marchand : mêmes règles et alertes que la synchro. */
export async function importerOffres(tenantId: string, fournisseurId: string, offres: OffreBrute[]) {
  const f = await fournisseurDe(tenantId, fournisseurId);
  const ctx = await contexte(tenantId);
  const { lignes, erreurs } = await preparer(f, offres.map((o) => ({ ...o, devise: f.deviseCout ?? ctx.devise })), ctx);
  return { ...(await appliquerLignes(f, lignes, "fichier", ctx.devise)), erreurs };
}

/**
 * Passage de synchro : relit CJ et les flux, applique stock et règles, crée les alertes.
 * Sans `forcer`, seuls les produits / flux non relus depuis 6 h sont lus, par lots : le reste
 * attend le passage suivant (`resteAFaire`).
 */
export async function synchroniserFournisseurs(tenantId?: string, opts: { fournisseurId?: string; forcer?: boolean } = {}) {
  const debut = Date.now();
  const limite = new Date(debut - RELECTURE_MS);
  let appels = APPELS_CJ_PAR_PASSAGE;
  const fournisseurs = await prisma.fournisseur.findMany({
    where: { actif: true, sourcePrix: { in: ["cj", "flux"] }, ...(tenantId && { tenantId }), ...(opts.fournisseurId && { id: opts.fournisseurId }) },
    orderBy: { synchroLe: { sort: "asc", nulls: "first" } },
    take: 50,
  });
  const bilan = { fournisseursLus: 0, produitsAnalyses: 0, prixAppliques: 0, prixEnAttente: 0, pauses: 0, erreurs: [] as string[], resteAFaire: false };
  const contextes = new Map<string, Contexte>();

  for (const f of fournisseurs) {
    if (Date.now() - debut > BUDGET_MS || appels <= 0) { bilan.resteAFaire = true; break; }
    try {
      let offres: Offre[];
      if (f.sourcePrix === "flux") {
        if (!f.fluxUrl || (!opts.forcer && f.synchroLe && f.synchroLe > limite)) continue;
        if (!contextes.has(f.tenantId)) contextes.set(f.tenantId, await contexte(f.tenantId));
        offres = (await lireFlux(f.fluxUrl)).map((o) => ({ ...o, devise: f.deviseCout ?? contextes.get(f.tenantId)!.devise }));
      } else {
        if (!f.cjCle) continue;
        const aLire = await prisma.produit.findMany({
          where: { tenantId: f.tenantId, fournisseurId: f.id, refFournisseur: { not: null }, ...(!opts.forcer && { OR: [{ synchroFournisseurLe: null }, { synchroFournisseurLe: { lt: limite } }] }) },
          orderBy: { synchroFournisseurLe: { sort: "asc", nulls: "first" } },
          take: appels, select: { id: true, refFournisseur: true },
        });
        if (!aLire.length) continue;
        if (aLire.length === appels) bilan.resteAFaire = true;
        appels -= aLire.length;
        offres = await lecteurCJ(f).lireOffres(aLire.map((p) => p.refFournisseur!));
        await prisma.produit.updateMany({ where: { id: { in: aLire.map((p) => p.id) } }, data: { synchroFournisseurLe: new Date() } });
      }
      if (!contextes.has(f.tenantId)) contextes.set(f.tenantId, await contexte(f.tenantId));
      const ctx = contextes.get(f.tenantId)!;
      const { lignes, erreurs } = await preparer(f, offres, ctx);
      const r = await appliquerLignes(f, lignes, f.sourcePrix as SourceOffres, ctx.devise);
      bilan.fournisseursLus++;
      bilan.produitsAnalyses += r.analyses;
      bilan.prixAppliques += r.appliques;
      bilan.prixEnAttente += r.enAttente;
      bilan.pauses += r.pauses;
      bilan.erreurs.push(...erreurs.map((e) => `${f.nom} : ${e}`));
      await prisma.fournisseur.update({ where: { id: f.id }, data: { synchroLe: new Date(), synchroErreur: erreurs[0]?.slice(0, 300) ?? null } });
    } catch (e) {
      const message = (e as Error).message?.slice(0, 300) || "Erreur inconnue";
      bilan.erreurs.push(`${f.nom} : ${message}`);
      await prisma.fournisseur.update({ where: { id: f.id }, data: { synchroLe: new Date(), synchroErreur: message } }).catch(() => {});
    }
  }

  // Commandes transmises au fournisseur depuis plus de 7 jours et pas encore expédiées.
  const maintenant = Date.now();
  const commandesEnRetard = await prisma.commandeFournisseur.findMany({
    where: { statut: { in: ["envoye", "confirme"] }, ...(tenantId && { tenantId }), createdAt: { lt: new Date(maintenant - 7 * 86400_000) } },
    include: { fournisseur: { select: { nom: true, delaiLivraison: true } }, commande: { select: { numero: true, clientNom: true } } },
    take: 50,
  });

  return {
    ok: true,
    ...bilan,
    commandesEnRetard: commandesEnRetard.length,
    commandesRetardDetail: commandesEnRetard.map((cf) => ({
      commandeNumero: cf.commande.numero,
      clientNom: cf.commande.clientNom,
      fournisseur: cf.fournisseur.nom,
      delaiEstime: cf.fournisseur.delaiLivraison,
      joursEcoules: Math.floor((maintenant - cf.createdAt.getTime()) / 86400_000),
    })),
  };
}

// ─── Changements de prix en attente : accord du marchand ──────────────────────

export async function listerChangements(tenantId: string, fournisseurId?: string) {
  const include = { produit: { select: { nom: true, images: true, prix: true, actif: true, pauseFournisseur: true } }, fournisseur: { select: { nom: true } } } as const;
  const filtre = { tenantId, ...(fournisseurId && { fournisseurId }) };
  const [enAttente, historique] = await Promise.all([
    prisma.changementCoutFournisseur.findMany({ where: { ...filtre, statut: "en_attente" }, include, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.changementCoutFournisseur.findMany({ where: { ...filtre, statut: { not: "en_attente" } }, include, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return { enAttente, historique };
}

/** Applique les nouveaux prix proposés (accord du marchand) ; lève la pause « marge » si la marge redevient suffisante. */
export async function appliquerChangements(tenantId: string, ids: string[] | "tous") {
  const changements = await prisma.changementCoutFournisseur.findMany({
    where: { tenantId, statut: "en_attente", ...(ids !== "tous" && { id: { in: ids } }) },
    include: { produit: { select: { prixCompare: true, prixFournisseur: true, pauseFournisseur: true } }, fournisseur: { select: { margeMin: true } } },
    take: 500,
  });
  let remisEnVente = 0;
  for (const c of changements) {
    const data: { prix: number; prixCompare?: number | null; actif?: boolean; pauseFournisseur?: null } = { prix: c.prixPropose };
    if (c.prixComparePropose !== null) data.prixCompare = c.prixComparePropose;
    else if (c.produit.prixCompare !== null && c.produit.prixCompare <= c.prixPropose) data.prixCompare = null;
    if (c.produit.pauseFournisseur === "marge" && marge(c.prixPropose, c.produit.prixFournisseur ?? c.nouveauCout) >= c.fournisseur.margeMin) {
      data.actif = true; data.pauseFournisseur = null; remisEnVente++;
    }
    await prisma.$transaction([
      prisma.produit.update({ where: { id: c.produitId }, data }),
      prisma.changementCoutFournisseur.update({ where: { id: c.id }, data: { statut: "applique", traiteLe: new Date() } }),
    ]);
  }
  return { appliques: changements.length, remisEnVente };
}

export async function ignorerChangements(tenantId: string, ids: string[] | "tous") {
  const r = await prisma.changementCoutFournisseur.updateMany({ where: { tenantId, statut: "en_attente", ...(ids !== "tous" && { id: { in: ids } }) }, data: { statut: "ignore", traiteLe: new Date() } });
  return { ignores: r.count };
}
