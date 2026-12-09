// Plan du site d'une boutique, servi sur sa propre adresse (/sitemap.xml, réécrit par proxy.ts) :
// accueil, catalogue, collections, pages publiées, à propos, contact et tous les produits actifs (avec images).
// Plus de 5 000 produits : /sitemap.xml devient un index de /sitemap.xml?page=N.
import type { NextRequest } from "next/server";
import { adresse, pagesBoutique, reponseXml, xmlIndex, xmlUrlset } from "@/lib/seo-boutique";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const brut = req.nextUrl.searchParams.get("page");
  const page = Math.max(1, Number.parseInt(brut ?? "1", 10) || 1);
  const r = await pagesBoutique((await params).slug, page).catch(() => null);
  if (!r) return new Response("Boutique introuvable", { status: 404 });
  if (!brut && r.nbPlans > 1) return reponseXml(xmlIndex(Array.from({ length: r.nbPlans }, (_, i) => ({ loc: adresse(r.tenant, `/sitemap.xml?page=${i + 1}`) }))));
  return reponseXml(xmlUrlset(r.urls));
}
