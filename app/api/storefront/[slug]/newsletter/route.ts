import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { demanderCode, emailValide, verifierCode } from "@/lib/code-acheteur";

const limite = rateLimit({ windowMs: 60_000, max: 5, keyPrefix: "formulaire-vitrine" });

// POST public — inscription newsletter de la boutique, e-mail confirmé par code
// (formulaires « S'inscrire » des designs, components/storefront/NewsletterDesign.tsx) :
// { email }        → envoie un code à 6 chiffres (lib/code-acheteur.ts)
// { email, code }  → code juste : l'abonné rejoint les clients du marchand (0 commande,
//                    « Abonné newsletter ») et son espace client est ouvert (token).
// site_web : honeypot anti-spam.
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const rl = limite.check(getClientIp(req));
  if (!rl.success) return rateLimitResponse(rl.reset);
  const { slug } = await params;
  const body = await req.json().catch(() => ({}));
  if (body?.site_web) return NextResponse.json({ ok: true });
  const email = emailValide(body?.email);
  if (!email) return NextResponse.json({ error: "Adresse e-mail invalide" }, { status: 400 });

  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, nomBoutique: true } });
  if (!tenant) return NextResponse.json({ error: "Boutique introuvable" }, { status: 404 });
  return body.code ? verifierCode(tenant, email, body.code, true) : demanderCode(tenant, email, true);
}
