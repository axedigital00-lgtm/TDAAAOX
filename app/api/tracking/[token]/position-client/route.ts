// Le client partage sa position depuis la page de suivi (lien client, trackingToken) quand il ne l'a pas
// donnée au checkout : l'itinéraire et l'annonce « livreur proche » deviennent justes.
import { NextResponse, after } from "next/server";
import { prevenirLivreurPositionClient } from "@/lib/notifications-commande";
import { prisma } from "@/lib/prisma";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { lirePosition } from "@/lib/logistique/position";

const limite = rateLimit({ windowMs: 60_000, max: 6, keyPrefix: "position-client" });

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rl = limite.check(token);
  if (!rl.success) return rateLimitResponse(rl.reset);
  const corps = await req.json().catch(() => null);
  const position = lirePosition(corps?.lat, corps?.lng);
  if (!position) return NextResponse.json({ error: "Position invalide" }, { status: 400 });

  // Seulement tant que la commande n'est ni livrée ni annulée.
  const { count } = await prisma.commande.updateMany({
    where: { trackingToken: token, statut: { notIn: ["livree", "annulee", "remboursee"] } },
    data: { latitudeClient: position.lat, longitudeClient: position.lng },
  });
  if (!count) return NextResponse.json({ error: "Commande introuvable ou déjà terminée." }, { status: 404 });
  // Livreur assigné prévenu (une fois) que l'itinéraire est maintenant juste.
  after(async () => { const c = await prisma.commande.findUnique({ where: { trackingToken: token }, select: { id: true } }); if (c) await prevenirLivreurPositionClient(c.id); });
  return NextResponse.json({ ok: true });
}
