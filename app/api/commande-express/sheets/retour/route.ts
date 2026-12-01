// Retour de Google après l'accord du marchand. La boutique vient de la session, jamais du paramètre.
import { NextRequest, NextResponse, after } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { relierCompte, sheetsConfigure, synchroniserSheets } from "@/lib/commande-express/sheets";
import { verifierEtatOAuth } from "@/lib/mcp/oauth-etat";

export async function GET(req: NextRequest) {
  const page = (q: string) => NextResponse.redirect(new URL(`/dashboard/commande-express/sheets?${q}`, process.env.NEXT_PUBLIC_APP_URL || req.url));
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  if (!(await verifierEtatOAuth(req.nextUrl.searchParams.get("state")))) return page("erreur=expire");
  const code = req.nextUrl.searchParams.get("code");
  if (!sheetsConfigure() || !code) return page("erreur=refus");
  try { await relierCompte(c.tenantId, code); }
  catch (e) { console.warn("[sheets] connexion :", e instanceof Error ? e.message : e); return page("erreur=connexion"); }
  after(() => synchroniserSheets(c.tenantId).catch(() => null));
  return page("ok=1");
}
