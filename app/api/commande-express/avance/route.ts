// Releasit COD AXSO — réglages avancés : équipe de confirmation (tourniquet), scripts d'appel,
// réputation partagée entre boutiques, code de vérification WhatsApp.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { lireEquipe, lireScripts, schemaEquipe, schemaScripts } from "@/lib/commande-express/equipe";
import { lireOtp, schemaOtp, whatsappDisponible } from "@/lib/commande-express/otp";

/** Personnes qui peuvent confirmer : le propriétaire et les membres actifs ayant un compte. */
async function membres(tenantId: string) {
  const [proprio, equipe] = await Promise.all([
    prisma.user.findMany({ where: { tenantId, role: "owner" }, select: { id: true, name: true, email: true }, take: 3 }),
    prisma.membreEquipe.findMany({ where: { tenantId, actif: true, statut: "actif", userId: { not: null } }, select: { userId: true, nom: true } }),
  ]);
  return [...proprio.map((u) => ({ userId: u.id, nom: u.name || u.email || "Propriétaire" })), ...equipe.map((m) => ({ userId: m.userId!, nom: m.nom }))];
}

export async function GET() {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  const [r, liste, produits] = await Promise.all([
    prisma.reglagesCommandeExpress.findUnique({ where: { tenantId: c.tenantId }, select: { equipe: true, scripts: true, reputationPartagee: true, otp: true } }),
    membres(c.tenantId),
    prisma.produit.findMany({ where: { tenantId: c.tenantId, actif: true, type: { in: ["physique", "dropshipping"] } }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 300 }),
  ]);
  return NextResponse.json({ equipe: lireEquipe(r?.equipe), scripts: lireScripts(r?.scripts), reputationPartagee: r?.reputationPartagee ?? false, otp: lireOtp(r?.otp), whatsapp: whatsappDisponible(), membres: liste, produits });
}

export async function PATCH(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const b = await req.json().catch(() => ({}));
  const data: Prisma.ReglagesCommandeExpressUpdateInput = {};
  if (b.equipe !== undefined) {
    const e = schemaEquipe.safeParse(b.equipe);
    if (!e.success) return NextResponse.json({ error: "Équipe invalide" }, { status: 400 });
    const permis = new Set((await membres(c.tenantId)).map((m) => m.userId));
    data.equipe = { tourniquet: e.data.tourniquet, agents: e.data.agents.filter((a) => permis.has(a)), prochain: 0 };
  }
  if (b.scripts !== undefined) {
    const s = schemaScripts.safeParse(b.scripts);
    if (!s.success) return NextResponse.json({ error: "Scripts invalides" }, { status: 400 });
    data.scripts = s.data as Prisma.InputJsonValue;
  }
  if (typeof b.reputationPartagee === "boolean") data.reputationPartagee = b.reputationPartagee;
  if (b.otp !== undefined) {
    const o = schemaOtp.safeParse(b.otp);
    if (!o.success) return NextResponse.json({ error: "Réglage du code invalide" }, { status: 400 });
    data.otp = o.data;
  }
  await prisma.reglagesCommandeExpress.upsert({ where: { tenantId: c.tenantId }, create: { ...(data as Omit<Prisma.ReglagesCommandeExpressCreateInput, "tenantId">), tenantId: c.tenantId }, update: data });
  return GET();
}
