// Espace agence : assigner une course confiée par une boutique à un livreur de l'agence (PATCH),
// ou la rendre à la boutique (POST { action: "rendre" }). Mêmes effets que l'assignation par le marchand.
import { NextRequest, NextResponse } from "next/server";
import { limiter, refus, sessionLogistique } from "@/lib/logistique/api";
import { agenceDuCompte, rendreCourse } from "@/lib/agences-livraison";
import { assignerLivreurCommande } from "@/lib/cycle-livraison";

async function agenceActive() {
  const s = await sessionLogistique();
  const agence = s ? await agenceDuCompte(s.userId) : null;
  if (!s || !agence) return { erreur: refus(403, "Accès refusé") };
  if (agence.suspendu) return { erreur: refus(403, "Agence suspendue") };
  const l = limiter(s.userId);
  return l ? { erreur: l } : { agence, erreur: null };
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const a = await agenceActive();
  if (a.erreur) return a.erreur;
  const { livreurId } = await req.json().catch(() => ({}));
  const r = await assignerLivreurCommande({ commandeId: (await params).id, agenceId: a.agence.id, livreurId: typeof livreurId === "string" && livreurId ? livreurId : null, source: "agence" });
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code }, { status: r.status });
  return NextResponse.json({ success: true, livreurNom: r.livreurNom });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const a = await agenceActive();
  if (a.erreur) return a.erreur;
  const { action, motif } = await req.json().catch(() => ({}));
  if (action !== "rendre") return refus(400, "Action inconnue");
  const r = await rendreCourse(a.agence.id, (await params).id, typeof motif === "string" ? motif : null);
  return r.ok ? NextResponse.json({ success: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
