// Paramètres › Moyens de paiement : enregistrement avec les mêmes contrôles que Stella (lib/paiements/reglages-paiement.ts).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireNiveau } from "@/lib/permissions-server";
import { enregistrerReglagesPaiement } from "@/lib/paiements/reglages-paiement";

export async function PUT(request: Request) {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId;
  if (!session || !tenantId) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await requireNiveau(session, "parametres", "ecriture");
  if (refus) return NextResponse.json({ error: refus.error }, { status: refus.status });
  const r = await enregistrerReglagesPaiement(tenantId, (await request.json().catch(() => null)) ?? {});
  return r.ok ? NextResponse.json({ reglages: r.reglages }) : NextResponse.json({ error: r.erreur }, { status: 400 });
}
