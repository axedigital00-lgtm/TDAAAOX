// Synchro prix & stock d'un fournisseur (dropshipping) : règles de prix, interrupteurs,
// connexion CJdropshipping, flux CSV, produits liés, import de prix avec aperçu.
// GET   → réglages (sans secret), produits liés, produits liables.
// PATCH → réglages ; `cjCle` est vérifiée chez CJ puis enregistrée chiffrée (null = déconnecter).
// POST  → FormData { fichier } : aperçu d'un import de prix ;
//         JSON { action } : importer | apercu_flux | chercher_cj | lier | delier | synchroniser.
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { accesSourcing, erreur, journaliser, reponseErreur } from "@/lib/sourcing/acces";
import { chiffrer } from "@/lib/chiffrement";
import { lireTableur, FichierIllisible } from "@/lib/excel";
import { jetonsCJ } from "@/lib/fournisseurs/cj";
import { lignesPrixFournisseur } from "@/lib/fournisseurs/regles";
import { apercuImport, importerOffres, lecteurCJ, lireFlux, synchroniserFournisseurs } from "@/lib/sync-fournisseurs";

type Ctx = { params: Promise<{ id: string }> };
const MAX_OCTETS = 5 * 1024 * 1024;

const schemaPalier = z.object({ jusqua: z.coerce.number().positive(), mode: z.enum(["pourcentage", "fixe"]), valeur: z.coerce.number().min(0) });
const schemaReglages = z.object({
  margeMode: z.enum(["pourcentage", "fixe"]),
  margeAuto: z.coerce.number().min(0).max(10),
  margeFixe: z.coerce.number().min(0).nullable(),
  paliersPrix: z.array(schemaPalier).max(10),
  arrondiPrix: z.string().regex(/^\d{1,6}$/, "Terminaison : des chiffres seulement, ex. 900").nullable(),
  prixBarrePct: z.coerce.number().min(0).max(5).nullable(),
  prixAuto: z.boolean(),
  stockAuto: z.boolean(),
  actionRupture: z.enum(["masquer", "stock0", "prevenir"]),
  margeMin: z.coerce.number().min(0).max(0.95),
  sourcePrix: z.enum(["manuel", "cj", "flux"]),
  fluxUrl: z.string().url().startsWith("https://", "Le lien du flux doit commencer par https://").max(2000).nullable(),
  deviseCout: z.string().regex(/^[A-Z]{3}$/).nullable(),
  cjCle: z.string().trim().min(10).max(200).nullable(),
}).partial();

const schemaOffres = z.array(z.object({ ref: z.string().trim().min(1).max(200), cout: z.number().positive(), stock: z.number().int().nullable() })).min(1).max(5000);

async function fournisseur(tenantId: string, id: string) {
  return prisma.fournisseur.findFirst({ where: { id, tenantId } });
}

export async function GET(_req: Request, { params }: Ctx) {
  const acces = await accesSourcing();
  if (acces instanceof NextResponse) return acces;
  const { id } = await params;
  const f = await fournisseur(acces.tenantId, id);
  if (!f) return erreur("Fournisseur introuvable", 404);
  const [produits, autres, tenant, enAttente] = await Promise.all([
    prisma.produit.findMany({
      where: { tenantId: acces.tenantId, fournisseurId: id },
      select: { id: true, nom: true, sku: true, prix: true, stock: true, actif: true, prixFournisseur: true, refFournisseur: true, stockFournisseur: true, pauseFournisseur: true, synchroFournisseurLe: true },
      orderBy: { nom: "asc" }, take: 500,
    }),
    prisma.produit.findMany({ where: { tenantId: acces.tenantId, fournisseurId: null, type: { in: ["physique", "dropshipping"] } }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 500 }),
    prisma.tenant.findUnique({ where: { id: acces.tenantId }, select: { devise: true } }),
    prisma.changementCoutFournisseur.count({ where: { tenantId: acces.tenantId, fournisseurId: id, statut: "en_attente" } }),
  ]);
  const { cjCle, cjJetons, ...reglages } = f;
  return NextResponse.json({ reglages: { ...reglages, cjConnecte: !!cjCle }, produits, autres, devise: tenant?.devise ?? "XAF", enAttente });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const acces = await accesSourcing();
  if (acces instanceof NextResponse) return acces;
  const { id } = await params;
  try {
    if (!(await fournisseur(acces.tenantId, id))) return erreur("Fournisseur introuvable", 404);
    const { cjCle, paliersPrix, ...data } = schemaReglages.parse(await req.json());
    const secrets: { cjCle?: string | null; cjJetons?: string | null } = {};
    if (cjCle === null) Object.assign(secrets, { cjCle: null, cjJetons: null });
    else if (cjCle) {
      // La clé n'est enregistrée qu'une fois acceptée par CJ.
      const jetons = await jetonsCJ(cjCle, null);
      Object.assign(secrets, { cjCle: chiffrer(cjCle), cjJetons: chiffrer(JSON.stringify(jetons)) });
    }
    await prisma.fournisseur.update({ where: { id }, data: { ...data, ...secrets, ...(paliersPrix && { paliersPrix }) } });
    await journaliser(acces, "fournisseur_synchro_reglages", id, { ...data, ...(cjCle !== undefined && { cj: cjCle ? "connecte" : "deconnecte" }) });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return reponseErreur(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  const acces = await accesSourcing();
  if (acces instanceof NextResponse) return acces;
  const { id } = await params;
  try {
    const f = await fournisseur(acces.tenantId, id);
    if (!f) return erreur("Fournisseur introuvable", 404);

    // Fichier de prix : aperçu seulement, rien n'est écrit.
    if (req.headers.get("content-type")?.includes("multipart/form-data")) {
      const fichier = (await req.formData().catch(() => null))?.get("fichier");
      if (!(fichier instanceof File)) return erreur("Aucun fichier reçu");
      if (fichier.size > MAX_OCTETS) return erreur("Fichier trop lourd (5 Mo maximum)");
      let lignes: Record<string, unknown>[];
      try { lignes = await lireTableur(fichier.name, new Uint8Array(await fichier.arrayBuffer())); }
      catch (e) { return erreur(e instanceof FichierIllisible ? e.message : "Fichier illisible"); }
      const { offres, erreurs } = lignesPrixFournisseur(lignes);
      if (!offres.length) return erreur(erreurs[0] ?? "Aucune ligne lisible");
      return NextResponse.json({ ...(await apercuImport(acces.tenantId, id, offres)), offres, erreursLecture: erreurs });
    }

    const body = await req.json().catch(() => ({}));
    switch (body.action) {
      case "importer": {
        const r = await importerOffres(acces.tenantId, id, schemaOffres.parse(body.offres));
        await journaliser(acces, "fournisseur_import_prix", id, { lignes: body.offres.length, appliques: r.appliques, enAttente: r.enAttente });
        return NextResponse.json(r);
      }
      case "apercu_flux": {
        const offres = await lireFlux(z.string().url().parse(body.url));
        return NextResponse.json({ ...(await apercuImport(acces.tenantId, id, offres)), offres, erreursLecture: [] });
      }
      case "chercher_cj": {
        const saisie = z.string().trim().min(3).max(500).parse(body.saisie);
        return NextResponse.json({ variantes: await lecteurCJ(f).chercher(saisie) });
      }
      case "lier": {
        const produitId = z.string().min(1).parse(body.produitId);
        const ref = z.string().trim().max(200).nullable().parse(body.ref || null);
        const p = await prisma.produit.findFirst({ where: { id: produitId, tenantId: acces.tenantId }, select: { refFournisseur: true, fournisseurId: true } });
        if (!p) return erreur("Produit introuvable", 404);
        const nouvelleRef = p.refFournisseur !== ref || p.fournisseurId !== id;
        await prisma.produit.update({
          where: { id: produitId },
          data: { fournisseurId: id, nomFournisseur: f.nom, refFournisseur: ref, ...(nouvelleRef && { stockFournisseur: null, synchroFournisseurLe: null }) },
        });
        return NextResponse.json({ ok: true });
      }
      case "delier": {
        const r = await prisma.produit.updateMany({ where: { id: String(body.produitId), tenantId: acces.tenantId, fournisseurId: id }, data: { fournisseurId: null, refFournisseur: null, stockFournisseur: null, pauseFournisseur: null, synchroFournisseurLe: null } });
        return r.count ? NextResponse.json({ ok: true }) : erreur("Produit introuvable", 404);
      }
      case "synchroniser": {
        if (f.sourcePrix === "manuel") return erreur("Choisissez d'abord une source de prix : CJdropshipping ou flux CSV.");
        return NextResponse.json(await synchroniserFournisseurs(acces.tenantId, { fournisseurId: id, forcer: true }));
      }
      default:
        return erreur("Action inconnue");
    }
  } catch (e) {
    return reponseErreur(e);
  }
}
