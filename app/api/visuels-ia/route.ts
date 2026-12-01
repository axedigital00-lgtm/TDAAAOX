// Images IA de la boutique connectée : suivi (GET), avancer la file (POST « avancer »), garder, refaire
// ou remplacer une image. Module « boutique ».
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireNiveau } from "@/lib/permissions-server";
import { prisma } from "@/lib/prisma";
import { cloudflareConfigure, usageImagesDuJour } from "@/lib/ia/cloudflare-images";
import { IMAGES_MAX_PAR_BOUTIQUE } from "@/lib/ia/cloudflare-regles";
import { traiterVisuels, visuelsBoutique } from "@/lib/visuels-ia/service";
import { affichage } from "@/lib/visuels-ia/regles";

export const maxDuration = 60;

async function boutique(niveau: "lecture" | "ecriture") {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  return tenantId && !(await requireNiveau(session, "boutique", niveau)) ? tenantId : undefined;
}

async function etat(tenantId: string) {
  const [liste, usage] = await Promise.all([visuelsBoutique(tenantId), usageImagesDuJour(tenantId)]);
  const ids = liste.filter((v) => v.type === "produit").map((v) => v.cle.slice(8));
  const noms = new Map((await prisma.produit.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, nom: true } })).map((p) => [p.id, p.nom]));
  const pret = cloudflareConfigure();
  return {
    total: liste.length, prets: liste.filter((v) => v.url).length, moteur: pret,
    enCours: liste.some((v) => !v.url && affichage(v, pret) === "fond"),
    restantes: Math.max(0, IMAGES_MAX_PAR_BOUTIQUE - usage.images),
    images: liste.map((v) => ({ id: v.id, cle: v.cle, type: v.type, nom: v.type === "produit" ? noms.get(v.cle.slice(8)) ?? null : null, sujet: v.sujet, statut: v.statut, url: v.url, aVerifier: v.aVerifier, garde: v.garde, affichage: affichage(v, pret), repriseAt: v.prochainEssaiAt })),
  };
}

export async function GET() {
  const tenantId = await boutique("lecture");
  if (!tenantId) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  return NextResponse.json(await etat(tenantId));
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("avancer") }),
  z.object({ action: z.literal("garder"), id: z.string() }),
  z.object({ action: z.literal("refaire"), id: z.string() }),
  z.object({ action: z.literal("remplacer"), id: z.string(), url: z.string().max(3_000_000).regex(/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/) }),
]);

export async function POST(req: NextRequest) {
  const tenantId = await boutique("ecriture");
  if (!tenantId) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Demande invalide" }, { status: 400 });
  if (p.data.action === "avancer") {
    await traiterVisuels({ tenantId, max: 1 });
    return NextResponse.json(await etat(tenantId));
  }
  const v = await prisma.visuelIa.findFirst({ where: { id: p.data.id, tenantId, type: { not: "textes" } } });
  if (!v) return NextResponse.json({ error: "Image introuvable" }, { status: 404 });
  if (p.data.action === "garder") await prisma.visuelIa.update({ where: { id: v.id }, data: { garde: true, aVerifier: false } });
  else if (p.data.action === "refaire") {
    if (v.statut === "encours") return NextResponse.json({ error: "Image déjà en cours de création" }, { status: 409 });
    // L'image actuelle reste affichée tant que la nouvelle n'est pas prête.
    await prisma.visuelIa.update({ where: { id: v.id }, data: { statut: "attente", essais: 0, priorite: 2, garde: false, aVerifier: false, erreur: null, prochainEssaiAt: new Date() } });
  } else {
    const url = p.data.url;
    await prisma.visuelIa.update({ where: { id: v.id }, data: { statut: "remplace", url, garde: true, aVerifier: false, verrouAt: null } });
    if (v.type === "produit") {
      const id = v.cle.slice(8), prod = await prisma.produit.findFirst({ where: { id, tenantId }, select: { images: true } });
      if (prod) await prisma.produit.update({ where: { id }, data: { images: [url, ...prod.images.filter((x) => x !== v.url && x !== url)] } });
    }
  }
  return NextResponse.json(await etat(tenantId));
}
