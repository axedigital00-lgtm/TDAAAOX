// Enregistre le résultat d'un appel de confirmation et répercute la décision sur la commande
// (confirmée ou annulée) par le cycle de livraison habituel : stock, notifications, WhatsApp,
// conversion serveur et ligne Google Sheets (lib/commande-express/appel.ts).
import { NextRequest, NextResponse } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { schemaAppel } from "@/lib/commande-express/confirmation";
import { appliquerAppel } from "@/lib/commande-express/appel";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const { id } = await params;
  const lu = schemaAppel.safeParse(await req.json().catch(() => ({})));
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  const r = await appliquerAppel({ tenantId: c.tenantId, ficheId: id, appel: lu.data, agent: { id: c.userId, nom: c.nom } });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
