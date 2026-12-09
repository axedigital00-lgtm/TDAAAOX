// Abonnement du CLIENT d'une commande aux notifications de suivi (sans compte), depuis la page de
// suivi (components/tracking/AbonnementSuivi.tsx). Le jeton de suivi (secret, 40 caractères) prouve
// l'accès à la commande, comme la page elle-même. Envoi : lib/push.ts pousserSuivi.
//   POST   { token, chemin, abonnement }  enregistre cet appareil pour cette commande
//   DELETE { token, endpoint }            désabonne cet appareil de cette commande
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { rateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { endpointAccepte } from "../route";

const limite = rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "push-suivi" });
const Corps = z.object({
  token: z.string().min(20).max(100),
  // Page ouverte au clic sur la notification : la page de suivi de CETTE commande, sur ce site.
  chemin: z.string().max(300),
  abonnement: z.object({ endpoint: z.string().max(1000).refine(endpointAccepte, "Service de push inconnu"), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) }),
});

export async function POST(req: NextRequest) {
  const rl = limite.check(getClientIp(req));
  if (!rl.success) return rateLimitResponse(rl.reset);
  const p = Corps.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ erreur: "Abonnement invalide" }, { status: 400 });
  const { token, chemin, abonnement: { endpoint, keys } } = p.data;
  if (!/^\/(?!\/)[\w\-/.]*$/.test(chemin) || !chemin.endsWith(`/tracking/${token}`)) return NextResponse.json({ erreur: "Page de suivi invalide" }, { status: 400 });
  const c = await prisma.commande.findUnique({ where: { trackingToken: token }, select: { id: true, statut: true } });
  if (!c) return NextResponse.json({ erreur: "Commande introuvable" }, { status: 404 });
  if (c.statut === "livree" || c.statut === "annulee") return NextResponse.json({ erreur: "Cette commande est terminée" }, { status: 409 });
  await prisma.abonnementSuivi.upsert({
    where: { endpoint_commandeId: { endpoint, commandeId: c.id } },
    create: { endpoint, commandeId: c.id, p256dh: keys.p256dh, auth: keys.auth, chemin },
    update: { p256dh: keys.p256dh, auth: keys.auth, chemin },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const corps = await req.json().catch(() => null);
  const c = await prisma.commande.findUnique({ where: { trackingToken: String(corps?.token ?? "") || "-" }, select: { id: true } });
  if (c) await prisma.abonnementSuivi.deleteMany({ where: { commandeId: c.id, endpoint: String(corps?.endpoint ?? "") } });
  return NextResponse.json({ ok: true });
}
