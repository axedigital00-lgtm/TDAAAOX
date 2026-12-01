// Statut changé dans la feuille Google (Apps Script du marchand) : signature HMAC, horodatage récent,
// puis même effet qu'un appel dans le centre de confirmation.
import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { dechiffrer } from "@/lib/chiffrement";
import { enregistrerAppel } from "@/lib/commande-express/appel";
import { envoyerAchatCommande } from "@/lib/commande-express/pixels-serveur";
import { synchroniserSheets } from "@/lib/commande-express/sheets";
import { resultatDepuisFeuille, retourValide, schemaRetour } from "@/lib/commande-express/sheets-regles";
import { rateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";

const limite = rateLimit({ windowMs: 60_000, max: 120, keyPrefix: "releasit-sheets" });

export async function POST(req: NextRequest) {
  const l = limite.check(getClientIp(req));
  if (!l.success) return rateLimitResponse(l.reset);
  const lu = schemaRetour.safeParse(await req.json().catch(() => null));
  if (!lu.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const r = lu.data;
  const cnx = await prisma.connexionSheets.findUnique({ where: { tenantId: r.boutique }, select: { actif: true, secretRetour: true } });
  const secret = cnx?.actif ? dechiffrer(cnx.secretRetour) : null;
  if (!secret || !retourValide(secret, r)) return NextResponse.json({ error: "Signature refusée" }, { status: 401 });
  const resultat = resultatDepuisFeuille(r.statut);
  if (!resultat) return NextResponse.json({ error: "Statut inconnu : choisissez-le dans la liste" }, { status: 422 });
  const commande = await prisma.commande.findFirst({ where: { tenantId: r.boutique, numero: r.numero }, select: { id: true } });
  const fiche = commande && (await prisma.commandeExpress.findFirst({ where: { tenantId: r.boutique, commandeId: commande.id }, select: { id: true, statutConfirmation: true } }));
  if (!fiche) return NextResponse.json({ error: "Commande introuvable" }, { status: 404 });
  if (fiche.statutConfirmation === resultat) return NextResponse.json({ ok: true, inchange: true });
  const x = await enregistrerAppel({ tenantId: r.boutique, ficheId: fiche.id, appel: { resultat, note: undefined, rappelA: resultat === "rappeler" ? new Date(Date.now() + 2 * 3_600_000) : undefined }, agent: { id: null, nom: "Google Sheets" } });
  if (!x.ok) return NextResponse.json({ error: x.error }, { status: x.status });
  after(async () => {
    if (resultat === "confirmee") await envoyerAchatCommande(r.boutique, fiche.id, "confirmation").catch(() => null);
    await synchroniserSheets(r.boutique).catch(() => null);
  });
  return NextResponse.json({ ok: true, avertissement: x.avertissement });
}
