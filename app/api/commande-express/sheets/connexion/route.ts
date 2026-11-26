// Google Sheets : envoie le marchand sur l'écran d'autorisation Google (droit drive.file seulement).
import { NextRequest, NextResponse } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { sheetsDisponible, urlConnexion } from "@/lib/commande-express/sheets";

export async function GET(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  if (!sheetsDisponible()) return NextResponse.redirect(new URL("/dashboard/commande-express/integrations?sheets=indisponible", req.url));
  return NextResponse.redirect(urlConnexion(c.tenantId, req.nextUrl.origin));
}
