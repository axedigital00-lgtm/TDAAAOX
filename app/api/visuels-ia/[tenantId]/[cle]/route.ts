// Image d'un emplacement du design (adresse stable posée à la création de la boutique) : image IA,
// fond aux couleurs du design pendant la génération, ou image de base si les modèles ne répondent plus.
import { NextRequest, NextResponse } from "next/server";
import { etatImageFiche, etatsVisuels } from "@/lib/visuels-ia/service";
import { cleDepuisAdresse } from "@/lib/fiche-complete";
import { imageDeBase } from "@/lib/visuels-ia/design";

const svg = (corps: string) => new NextResponse(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200">${corps}</svg>`, {
  headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=15", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" },
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenantId: string; cle: string }> }) {
  const { tenantId, cle } = await params;
  const [couleurs = "", base = ""] = (req.nextUrl.searchParams.get("c") ?? "").split("~");
  const [accent, fond] = couleurs.split("-").map((c) => (/^[0-9a-f]{6}$/.test(c) ? c : null));
  const cleFiche = cleDepuisAdresse(cle); // image d'une fiche produit complète (lib/fiche-complete.ts)
  const e = cleFiche ? await etatImageFiche(tenantId, cleFiche) : (await etatsVisuels(tenantId).catch(() => ({}) as Awaited<ReturnType<typeof etatsVisuels>>))[cle] ?? { base: true };
  if (e.url?.startsWith("data:image/")) {
    const [meta, b64] = e.url.split(",");
    return new NextResponse(Buffer.from(b64, "base64"), { headers: { "Content-Type": meta.slice(5).split(";")[0], "Cache-Control": "public, max-age=300" } });
  }
  const cible = e.url && /^(https:\/\/|\/api\/visuels-ia\/local\/)/.test(e.url) ? new URL(e.url, req.url) : e.base ? imageDeBase(base) : null;
  if (cible) return NextResponse.redirect(cible, { status: 302, headers: { "Cache-Control": "public, max-age=300" } });
  if (e.base) return svg(""); // design sans photo : son illustration reste visible dessous
  return svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#${fond ?? "eeeeee"}"/><stop offset="1" stop-color="#${accent ?? "8a8a8a"}" stop-opacity=".55"/></linearGradient></defs><rect width="100%" height="100%" fill="#${fond ?? "eeeeee"}"/><rect width="100%" height="100%" fill="url(#g)"/>`);
}
