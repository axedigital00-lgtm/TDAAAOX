// Livraison par défaut d'une boutique (Tenant.parametresLivraison.livreurDefaut), appliquée quand une
// commande est confirmée sans livreur : je livre moi-même (défaut), un livreur précis, ou une agence.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireNiveau } from "@/lib/permissions-server";
import { WHERE_AGENCES_OUVERTES, agenceAcceptable, assignableParBoutique, lireLivreurDefaut, whereLivreursBoutique } from "@/lib/livraison-perimetre";

async function boutique(niveau: "lecture" | "ecriture") {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  if (!session || !tenantId) return { erreur: NextResponse.json({ error: "Non autorisé" }, { status: 401 }) } as const;
  const refus = await requireNiveau(session, "commandes", niveau);
  return refus ? { erreur: NextResponse.json({ error: refus.error }, { status: refus.status }) } as const : { tenantId } as const;
}

export async function GET() {
  const b = await boutique("lecture");
  if ("erreur" in b) return b.erreur;
  const [tenant, livreurs, agences] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: b.tenantId }, select: { parametresLivraison: true } }),
    prisma.livreur.findMany({ where: whereLivreursBoutique(b.tenantId), select: { id: true, nom: true, tenantId: true }, orderBy: { nom: "asc" } }),
    prisma.fournisseurLogistique.findMany({ where: WHERE_AGENCES_OUVERTES, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 100 }),
  ]);
  return NextResponse.json({
    defaut: lireLivreurDefaut(tenant?.parametresLivraison),
    livreurs: livreurs.map((l) => ({ id: l.id, nom: l.nom, type: l.tenantId ? "boutique" : "independant" })),
    agences,
  });
}

const schema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("moi_meme") }),
  z.object({ mode: z.literal("livreur"), livreurId: z.string().min(1).max(40) }),
  z.object({ mode: z.literal("agence"), agenceId: z.string().min(1).max(40) }),
]);

export async function PUT(req: NextRequest) {
  const b = await boutique("ecriture");
  if ("erreur" in b) return b.erreur;
  const r = schema.safeParse(await req.json().catch(() => null));
  if (!r.success) return NextResponse.json({ error: "Choix invalide" }, { status: 400 });
  const d = r.data;
  if (d.mode === "livreur") {
    const l = await prisma.livreur.findUnique({ where: { id: d.livreurId }, select: { tenantId: true, agenceId: true, actif: true } });
    if (!l || !assignableParBoutique(l, b.tenantId)) return NextResponse.json({ error: "Livreur introuvable ou inactif" }, { status: 404 });
  } else if (d.mode === "agence") {
    const a = await prisma.fournisseurLogistique.findUnique({ where: { id: d.agenceId }, select: { type: true, statutLegal: true, suspendu: true } });
    if (!a || !agenceAcceptable(a)) return NextResponse.json({ error: "Agence introuvable, non vérifiée ou suspendue" }, { status: 404 });
  }
  const tenant = await prisma.tenant.findUnique({ where: { id: b.tenantId }, select: { parametresLivraison: true } });
  const actuel = tenant?.parametresLivraison && typeof tenant.parametresLivraison === "object" ? (tenant.parametresLivraison as Record<string, unknown>) : {};
  await prisma.tenant.update({ where: { id: b.tenantId }, data: { parametresLivraison: { ...actuel, livreurDefaut: d } } });
  return NextResponse.json({ defaut: d });
}
