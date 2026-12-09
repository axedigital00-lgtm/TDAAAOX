// Espace agence : valider, suspendre ou réactiver un de ses livreurs.
import { NextRequest, NextResponse } from "next/server";
import { limiter, refus, sessionLogistique } from "@/lib/logistique/api";
import { agenceDuCompte, changerEtatLivreurAgence } from "@/lib/agences-livraison";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const s = await sessionLogistique();
  const agence = s ? await agenceDuCompte(s.userId) : null;
  if (!s || !agence) return refus(403, "Accès refusé");
  const l = limiter(s.userId); if (l) return l;
  const { action } = await req.json().catch(() => ({}));
  if (action !== "valider" && action !== "suspendre") return refus(400, "Action inconnue");
  if (!(await changerEtatLivreurAgence(agence.id, (await params).id, action))) return refus(404, "Livreur introuvable dans votre agence");
  return NextResponse.json({ success: true });
}
