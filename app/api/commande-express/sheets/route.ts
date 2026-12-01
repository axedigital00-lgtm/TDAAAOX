// Google Sheets Releasit, côté marchand : état, colonnes, feuilles et règles, script de retour, synchro.
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chiffrer, dechiffrer } from "@/lib/chiffrement";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { creerFeuille, delierCompte, ErreurSheets, sheetsConfigure, synchroniserSheets, urlRetourStatuts } from "@/lib/commande-express/sheets";
import { COLONNES, lireColonnes, lireRegle, schemaRegle, scriptRetour } from "@/lib/commande-express/sheets-regles";

export const maxDuration = 60;

async function etat(tenantId: string) {
  const [c, feuilles, produits, villes, nb] = await Promise.all([
    prisma.connexionSheets.findUnique({ where: { tenantId }, select: { email: true, actif: true, colonnes: true, erreur: true, synchroAt: true } }),
    prisma.feuilleReleasit.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.produit.findMany({ where: { tenantId, actif: true, type: { in: ["physique", "dropshipping"] } }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 300 }),
    prisma.commande.findMany({ where: { tenantId }, select: { ville: true }, distinct: ["ville"], take: 100 }),
    prisma.ligneSheets.groupBy({ by: ["feuilleId"], where: { tenantId }, _count: { _all: true } }),
  ]);
  const parFeuille = new Map(nb.map((n) => [n.feuilleId, n._count._all]));
  return {
    disponible: sheetsConfigure(), connexion: c && { email: c.email, actif: c.actif, erreur: c.erreur, synchroAt: c.synchroAt }, colonnes: lireColonnes(c?.colonnes),
    colonnesPossibles: Object.entries(COLONNES).map(([id, x]) => ({ id, nom: x.nom })),
    feuilles: feuilles.map((f) => ({ id: f.id, nom: f.nom, url: f.url, actif: f.actif, erreur: f.erreur, regle: lireRegle(f.regle), commandes: parFeuille.get(f.id) ?? 0 })),
    produits, villes: villes.map((v) => v.ville).filter((v) => v && v !== "—").sort(),
  };
}

export async function GET() {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  return NextResponse.json(await etat(c.tenantId));
}

const nom = z.string().trim().min(2).max(80);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("colonnes"), colonnes: z.array(z.string().max(30)).min(2).max(30) }),
  z.object({ action: z.literal("ajouter"), nom, regle: schemaRegle }),
  z.object({ action: z.literal("regle"), id: z.string(), regle: schemaRegle }),
  z.object({ action: z.literal("activer"), id: z.string(), actif: z.boolean() }),
  z.object({ action: z.literal("retirer"), id: z.string() }),
  z.object({ action: z.literal("synchroniser") }),
  z.object({ action: z.literal("script") }),
  z.object({ action: z.literal("nouveau_secret") }),
  z.object({ action: z.literal("delier") }),
]);

export async function POST(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const lu = schema.safeParse(await req.json().catch(() => null));
  if (!lu.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  const d = lu.data, tenantId = c.tenantId;
  const cnx = await prisma.connexionSheets.findUnique({ where: { tenantId } });
  if (!cnx) return NextResponse.json({ error: "Compte Google non relié" }, { status: 409 });
  try {
    switch (d.action) {
      case "colonnes": await prisma.connexionSheets.update({ where: { tenantId }, data: { colonnes: lireColonnes(d.colonnes) } }); await synchroniserSheets(tenantId); break;
      case "ajouter":
        if ((await prisma.feuilleReleasit.count({ where: { tenantId } })) >= 10) return NextResponse.json({ error: "10 feuilles au maximum" }, { status: 409 });
        await creerFeuille(tenantId, { nom: d.nom, regle: d.regle }); await synchroniserSheets(tenantId); break;
      case "regle": await prisma.feuilleReleasit.updateMany({ where: { id: d.id, tenantId }, data: { regle: d.regle } }); await synchroniserSheets(tenantId); break;
      case "activer": await prisma.feuilleReleasit.updateMany({ where: { id: d.id, tenantId }, data: { actif: d.actif } }); if (d.actif) await synchroniserSheets(tenantId); break;
      case "retirer": await prisma.$transaction([prisma.ligneSheets.deleteMany({ where: { tenantId, feuilleId: d.id } }), prisma.feuilleReleasit.deleteMany({ where: { id: d.id, tenantId } })]); break;
      case "synchroniser": { const r = await synchroniserSheets(tenantId); return NextResponse.json({ ...(await etat(tenantId)), resultat: r }); }
      case "nouveau_secret": await prisma.connexionSheets.update({ where: { tenantId }, data: { secretRetour: chiffrer(randomBytes(32).toString("hex")) } });
      // eslint-disable-next-line no-fallthrough -- le nouveau script est renvoyé aussitôt
      case "script": {
        const x = await prisma.connexionSheets.findUniqueOrThrow({ where: { tenantId }, select: { secretRetour: true } });
        const secret = dechiffrer(x.secretRetour);
        if (!secret) return NextResponse.json({ error: "Secret illisible : créez-en un nouveau" }, { status: 409 });
        return NextResponse.json({ script: scriptRetour({ url: urlRetourStatuts(), boutique: tenantId, secret }) });
      }
      case "delier": await delierCompte(tenantId); break;
    }
  } catch (e) {
    if (e instanceof ErreurSheets) return NextResponse.json({ error: e.message }, { status: e.code >= 400 && e.code < 500 ? 409 : 502 });
    throw e;
  }
  return NextResponse.json(await etat(tenantId));
}
