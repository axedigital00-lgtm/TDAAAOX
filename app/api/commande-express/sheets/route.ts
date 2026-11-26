// Google Sheets (Releasit COD AXSO) : état de la connexion et code Apps Script de retour (GET),
// renvoi des commandes des 30 derniers jours absentes de la feuille (POST), déconnexion (DELETE).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { deconnecter, envoyerLigneSheets, etatSheets, scriptRetour } from "@/lib/commande-express/sheets";

export async function GET(req: NextRequest) {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  const etat = await etatSheets(c.tenantId);
  return NextResponse.json({ ...etat, script: etat.connecte ? scriptRetour(req.nextUrl.origin, c.tenantId) : null });
}

export async function POST() {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const fiches = await prisma.commandeExpress.findMany({ where: { tenantId: c.tenantId, commandeId: { not: null }, sheetsLigne: null, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, orderBy: { createdAt: "asc" }, select: { id: true }, take: 200 });
  let envoyees = 0;
  // Une à une, dans l'ordre : respecte les quotas de l'API Google et garde l'ordre chronologique.
  for (const f of fiches) if (await envoyerLigneSheets(c.tenantId, f.id)) envoyees++;
  return NextResponse.json({ envoyees, restantes: fiches.length - envoyees });
}

export async function DELETE() {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  await deconnecter(c.tenantId);
  return NextResponse.json({ ok: true });
}
