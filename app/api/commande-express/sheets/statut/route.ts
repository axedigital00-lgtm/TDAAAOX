// Google Sheets : statut modifié à la main dans la feuille du marchand (Apps Script), appliqué dans AXSO
// comme un appel de confirmation. Clé propre à la boutique (HMAC), commande cherchée dans cette boutique.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { cleRetourValide, resultatDepuisFeuille } from "@/lib/commande-express/sheets";
import { appliquerAppel } from "@/lib/commande-express/appel";

const limite = rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "releasit-sheets" });

export async function POST(req: NextRequest) {
  if (!limite.check(getClientIp(req)).success) return NextResponse.json({ error: "Trop de requêtes" }, { status: 429 });
  const b = await req.json().catch(() => null);
  if (!b || typeof b.boutique !== "string" || !cleRetourValide(b.boutique, b.cle)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const resultat = resultatDepuisFeuille(String(b.statut ?? ""));
  if (!resultat) return NextResponse.json({ ignore: true });
  const commande = await prisma.commande.findFirst({ where: { tenantId: b.boutique, numero: String(b.numero ?? "") }, select: { id: true } });
  const fiche = commande && await prisma.commandeExpress.findFirst({ where: { tenantId: b.boutique, commandeId: commande.id }, select: { id: true, statutConfirmation: true } });
  if (!fiche) return NextResponse.json({ error: "Commande introuvable" }, { status: 404 });
  if (fiche.statutConfirmation === resultat) return NextResponse.json({ ignore: true });
  const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 500) : undefined;
  const r = await appliquerAppel({ tenantId: b.boutique, ficheId: fiche.id, appel: { resultat, note }, agent: { id: null, nom: "Google Sheets" } });
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
}
