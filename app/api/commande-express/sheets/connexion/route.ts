// Départ de la connexion Google Sheets : redirige vers Google (accès limité aux fichiers créés par AXSO).
import { NextResponse } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { sheetsConfigure, urlConnexion } from "@/lib/commande-express/sheets";
import { creerEtatOAuth } from "@/lib/mcp/oauth-etat";

export async function GET(req: Request) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  if (!sheetsConfigure()) return NextResponse.redirect(new URL("/dashboard/commande-express/sheets?erreur=bientot", req.url));
  return NextResponse.redirect(urlConnexion(await creerEtatOAuth()));
}
