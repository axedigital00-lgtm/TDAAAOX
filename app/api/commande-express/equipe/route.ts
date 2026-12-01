// Centre de confirmation : tourniquet des agents et scripts d'appel.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { SCRIPT_DEFAUT, agentsPossibles, lireEquipe, schemaEquipe } from "@/lib/commande-express/equipe";

const lire = async (tenantId: string) => {
  const [r, agents] = await Promise.all([prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { confirmation: true } }), agentsPossibles(tenantId)]);
  return { ...lireEquipe(r?.confirmation), agents, modele: SCRIPT_DEFAUT };
};

export async function GET() {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  return NextResponse.json(await lire(c.tenantId));
}

export async function PATCH(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const r = schemaEquipe.safeParse(await req.json().catch(() => null));
  if (!r.success) return NextResponse.json({ error: r.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  const connus = new Set((await agentsPossibles(c.tenantId)).map((a) => a.id));
  const confirmation = { ...r.data, tourniquet: { ...r.data.tourniquet, agents: [...new Set(r.data.tourniquet.agents)].filter((a) => connus.has(a)) } };
  if (confirmation.tourniquet.actif && !confirmation.tourniquet.agents.length) return NextResponse.json({ error: "Choisissez au moins un agent" }, { status: 400 });
  await prisma.reglagesCommandeExpress.upsert({ where: { tenantId: c.tenantId }, create: { tenantId: c.tenantId, confirmation: confirmation as Prisma.InputJsonValue }, update: { confirmation: confirmation as Prisma.InputJsonValue } });
  return NextResponse.json(await lire(c.tenantId));
}
