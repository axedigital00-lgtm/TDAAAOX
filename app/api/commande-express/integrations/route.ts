// Releasit COD AXSO — conversions envoyées depuis le serveur (Meta, TikTok) : réglages et test.
// Les jetons ne sont jamais renvoyés : seulement « configuré » ou non.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { ecrirePixels, envoyerAchat, lirePixels, type ReglagesPixels } from "@/lib/commande-express/pixels-serveur";
import { listePixels } from "@/lib/pixels";

const jetons = z.record(z.string().max(40), z.string().max(600)).optional();
const schema = z.object({
  metaToken: z.string().max(600).optional(), tiktokToken: z.string().max(600).optional(), metaJetons: jetons, tiktokJetons: jetons,
  metaTestCode: z.string().max(40).optional(), modePurchase: z.enum(["creation", "confirmation"]).optional(),
});
const schemaTest = z.object({ reseau: z.enum(["meta", "tiktok"]), pixel: z.string().max(40) }).optional();

async function lire(tenantId: string) {
  const [t, r] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { metaPixelId: true, tiktokPixelId: true } }),
    prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { pixelsServeur: true } }),
  ]);
  return { meta: listePixels(t?.metaPixelId), tiktok: listePixels(t?.tiktokPixelId), brut: r?.pixelsServeur };
}

// Par pixel : « propre » (son jeton), « commun » (jeton commun en repli) ou null (rien ne part).
const parPixel = (ids: string[], propres: Record<string, string> | undefined, commun: string | undefined) =>
  ids.map((id) => ({ id, jeton: propres?.[id] ? "propre" as const : commun ? "commun" as const : null }));

async function etat(tenantId: string) {
  const l = await lire(tenantId);
  const p: ReglagesPixels = lirePixels(l.brut);
  return {
    meta: { pixels: parPixel(l.meta, p.metaJetons, p.metaToken), commun: !!p.metaToken },
    tiktok: { pixels: parPixel(l.tiktok, p.tiktokJetons, p.tiktokToken), commun: !!p.tiktokToken },
    metaTestCode: p.metaTestCode ?? "", modePurchase: p.modePurchase ?? "creation",
  };
}

export async function GET() {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  return NextResponse.json(await etat(c.tenantId));
}

export async function PATCH(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const lu = schema.safeParse(await req.json().catch(() => ({})));
  if (!lu.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  const l = await lire(c.tenantId);
  // Jetons par pixel : seulement pour les pixels de la boutique (Marketing → Suivi) ; « - » efface toujours.
  const garder = (m: Record<string, string> | undefined, ids: string[]) => m && Object.fromEntries(Object.entries(m).filter(([id, v]) => v === "-" || ids.includes(id)));
  const pixelsServeur = ecrirePixels(l.brut, { ...lu.data, metaJetons: garder(lu.data.metaJetons, l.meta), tiktokJetons: garder(lu.data.tiktokJetons, l.tiktok) });
  await prisma.reglagesCommandeExpress.upsert({ where: { tenantId: c.tenantId }, create: { tenantId: c.tenantId, pixelsServeur }, update: { pixelsServeur } });
  return NextResponse.json(await etat(c.tenantId));
}

/** Événement d'essai (montant 1, n° TEST-…) vers tous les pixels ou un seul ({ reseau, pixel }) :
 *  visible dans le Gestionnaire d'événements avec le code de test. */
export async function POST(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const seul = schemaTest.safeParse(await req.json().catch(() => undefined));
  if (!seul.success) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  const t = await prisma.tenant.findUnique({ where: { id: c.tenantId }, select: { devise: true, telephone: true, whatsappNumero: true, pays: true, nomBoutique: true } });
  const resultats = await envoyerAchat(c.tenantId, {
    numero: `TEST-${Date.now().toString(36)}`, montant: 1, devise: t?.devise ?? "XAF", telephone: t?.whatsappNumero || t?.telephone || "", pays: t?.pays, nom: t?.nomBoutique ?? "Test",
    produitIds: ["test"], ip: req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? null, userAgent: req.headers.get("user-agent"),
  }, seul.data);
  if (!Object.keys(resultats).length) return NextResponse.json({ error: "Ajoutez d'abord un jeton et un pixel" }, { status: 400 });
  return NextResponse.json({ resultats });
}
