// Google Sheets : retour de l'écran d'autorisation Google. La boutique vient du « state » signé ET doit être
// celle du marchand connecté ; la feuille est créée puis le marchand revient sur Intégrations.
import { NextRequest, NextResponse } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { connecter, lireEtat } from "@/lib/commande-express/sheets";

export async function GET(req: NextRequest) {
  const retour = (etat: string) => NextResponse.redirect(new URL(`/dashboard/commande-express/integrations?sheets=${etat}`, req.url));
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const q = req.nextUrl.searchParams;
  if (q.get("error")) return retour("refuse");
  const tenantId = lireEtat(q.get("state") ?? "");
  const code = q.get("code");
  if (!tenantId || tenantId !== c.tenantId || !code) return retour("expire");
  try {
    await connecter(tenantId, code, req.nextUrl.origin);
    return retour("ok");
  } catch (e) {
    console.error("[sheets] connexion", (e as Error).message);
    return retour("erreur");
  }
}
