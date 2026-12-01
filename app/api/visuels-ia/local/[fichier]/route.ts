// Poste local sans stockage Blob : image générée lue hors du dépôt (lib/visuels-ia/local.ts).
import { NextResponse } from "next/server";
import { lireLocal } from "@/lib/visuels-ia/local";

export async function GET(_: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const { fichier } = await params;
  const b = await lireLocal(fichier);
  if (!b) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return new NextResponse(new Uint8Array(b), { headers: { "Content-Type": `image/${fichier.split(".")[1].replace("jpg", "jpeg")}`, "Cache-Control": "public, max-age=3600" } });
}
