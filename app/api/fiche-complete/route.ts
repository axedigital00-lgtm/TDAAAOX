// « Régénérer la fiche complète » (Constructeur) : met la composition en file et la traite après la réponse.
import { NextResponse, after } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { demanderFicheComplete } from "@/lib/fiche-complete";
import { traiterVisuels } from "@/lib/visuels-ia/service";
import { aiLimiter, rateLimitResponse } from "@/lib/rate-limit";

const schema = z.object({ produitId: z.string().min(1) });

export async function POST(req: Request) {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  if (!tenantId) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
  const rl = aiLimiter.check(`fiche:${tenantId}`);
  if (!rl.success) return rateLimitResponse(rl.reset);
  const parse = schema.safeParse(await req.json().catch(() => null));
  if (!parse.success) return NextResponse.json({ message: "Produit manquant" }, { status: 400 });
  const produit = await prisma.produit.findFirst({ where: { id: parse.data.produitId, tenantId }, select: { id: true } });
  if (!produit) return NextResponse.json({ message: "Produit introuvable" }, { status: 404 });
  await demanderFicheComplete(tenantId, produit.id);
  after(() => traiterVisuels({ tenantId, dureeMs: 50_000 }).then(() => undefined));
  return NextResponse.json({ ok: true });
}

/** État de la composition (le Constructeur recharge la fiche quand elle est prête). */
export async function GET(req: Request) {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  if (!tenantId) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
  const produitId = new URL(req.url).searchParams.get("produitId") ?? "";
  const [v, t] = await Promise.all([
    prisma.visuelIa.findUnique({ where: { tenantId_cle: { tenantId, cle: `fiche:${produitId}` } }, select: { statut: true, erreur: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { themeConfig: true } }),
  ]);
  // La fiche composée : le Constructeur la reprend dans son état (sinon sa prochaine sauvegarde l'écraserait).
  const fiche = (t?.themeConfig as any)?.productPagesParProduit?.[produitId] ?? null;
  return NextResponse.json({ statut: v?.statut ?? "aucun", erreur: v?.erreur ?? null, fiche: v?.statut === "pret" ? fiche : null });
}
