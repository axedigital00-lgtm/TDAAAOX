// Recherche de noms de domaine à acheter : disponibilité et prix en FCFA (lib/registraire.ts).
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireNiveau } from "@/lib/permissions-server";
import { EXTENSIONS, ErreurRegistraire, racineDomaine, verifierDisponibilite } from "@/lib/registraire";
import { tauxDuJour } from "@/lib/taux-change";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session || !(session.user as any)?.tenantId) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const refus = await requireNiveau(session, "parametres", "lecture");
  if (refus) return NextResponse.json({ error: refus.error }, { status: refus.status });
  const racine = racineDomaine(req.nextUrl.searchParams.get("q") ?? "");
  if (!racine) return NextResponse.json({ error: "Entrez un nom, par exemple maboutique" }, { status: 400 });
  try {
    return NextResponse.json({ offres: await verifierDisponibilite(EXTENSIONS.map((e) => `${racine}.${e}`), await tauxDuJour()) });
  } catch (e) {
    const err = e instanceof ErreurRegistraire ? e : new ErreurRegistraire("Recherche indisponible pour le moment");
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
}
