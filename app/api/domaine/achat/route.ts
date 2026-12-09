// Achat d'un nom de domaine : POST { domaine, telephone } lance le paiement Mobile Money ;
// GET ?id= relit le paiement chez pawaPay puis renvoie les achats de la boutique. Voir lib/domaines-achat.ts.
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireNiveau } from "@/lib/permissions-server";
import { demarrerAchatDomaine, demarrerRenouvellement } from "@/lib/domaines-achat";
import { synchroniserPaiement } from "@/lib/paiements/abonnement";
import { ErreurRegistraire, codeTransfert } from "@/lib/registraire";
import { ErreurMobileMoney } from "@/lib/paiements/depot-direct";

async function contexte(niveau: "lecture" | "ecriture") {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  const userId = (session?.user as any)?.id as string | undefined;
  if (!session || !tenantId || !userId) return { erreur: NextResponse.json({ error: "Non authentifié" }, { status: 401 }) };
  const refus = await requireNiveau(session, "parametres", niveau);
  if (refus) return { erreur: NextResponse.json({ error: refus.error }, { status: refus.status }) };
  return { tenantId, userId };
}

export async function POST(req: NextRequest) {
  const c = await contexte("ecriture"); if (c.erreur) return c.erreur;
  const corps = await req.json().catch(() => ({}));
  try {
    const base = { tenantId: c.tenantId!, userId: c.userId!, telephone: String(corps.telephone ?? ""), origine: req.nextUrl.origin };
    if (corps.action === "renouveler") return NextResponse.json(await demarrerRenouvellement({ ...base, achatId: String(corps.achatId ?? "") }));
    if (corps.action === "code") {
      // Code de transfert : seulement pour un domaine acheté par cette boutique.
      const achat = await prisma.domaineAchete.findFirst({ where: { id: String(corps.achatId ?? ""), tenantId: c.tenantId, statut: "actif" }, select: { domaine: true } });
      if (!achat) return NextResponse.json({ error: "Domaine introuvable" }, { status: 404 });
      return NextResponse.json({ code: await codeTransfert(achat.domaine) });
    }
    return NextResponse.json(await demarrerAchatDomaine({ ...base, domaine: String(corps.domaine ?? "") }));
  } catch (e) {
    if (e instanceof ErreurRegistraire || e instanceof ErreurMobileMoney) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[domaine] achat", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Achat indisponible pour le moment" }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const c = await contexte("lecture"); if (c.erreur) return c.erreur;
  const id = req.nextUrl.searchParams.get("id");
  if (id) {
    const p = await prisma.paiementPawapay.findFirst({ where: { id, tenantId: c.tenantId, type: { in: ["domaine", "domaine_renouvellement"] } }, select: { statut: true } });
    if (p?.statut === "cree") await synchroniserPaiement(id).catch(() => null);
  }
  const achats = await prisma.domaineAchete.findMany({ where: { tenantId: c.tenantId }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, domaine: true, statut: true, prixXaf: true, expireLe: true, paiementId: true, erreur: true, createdAt: true } });
  return NextResponse.json({ achats });
}
