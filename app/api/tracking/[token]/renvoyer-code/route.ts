// « Renvoyer mon code » depuis la page de suivi client : le code de remise repart par les canaux du client.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { notifierEtapeCommande } from "@/lib/notifications-commande";

// 3 renvois par quart d'heure et par commande : assez pour un message perdu, pas de quoi spammer le client.
const limite = rateLimit({ windowMs: 15 * 60_000, max: 3, keyPrefix: "renvoi-code" });

export async function POST(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const rl = limite.check(token);
  if (!rl.success) return rateLimitResponse(rl.reset);
  const commande = await prisma.commande.findFirst({ where: { trackingToken: token }, select: { id: true, statut: true, codeLivraison: true } });
  if (!commande) return NextResponse.json({ error: "Commande introuvable" }, { status: 404 });
  if (!commande.codeLivraison || !["expediee", "tentative_echouee"].includes(commande.statut)) {
    return NextResponse.json({ error: "Le code n'est disponible que pendant la livraison." }, { status: 409 });
  }
  await notifierEtapeCommande({ commandeId: commande.id, etape: "code_renvoye" });
  return NextResponse.json({ ok: true });
}
