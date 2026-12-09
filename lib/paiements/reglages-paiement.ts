// Enregistrement des moyens de paiement d'une boutique : seul point d'écriture, partagé par l'écran
// Paramètres (PUT /api/parametres/paiement) et Stella (outil configurer_moyens_paiement).
// Les droits (module « parametres » en écriture) sont vérifiés par l'appelant.
import { prisma } from "@/lib/prisma";
import { validerReglagesPaiement, type ReglagesPaiement } from "@/lib/paiement-pays";

export async function enregistrerReglagesPaiement(tenantId: string, saisie: Partial<ReglagesPaiement>) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true, pays: true, parametresPaiement: true } });
  if (!t) return { ok: false as const, erreur: "Boutique introuvable" };
  const v = validerReglagesPaiement(t.parametresPaiement, saisie, t.pays);
  if (!v.ok) return v;
  // Les autres clés (notifications…) vivent dans le même JSON : gardées telles quelles.
  const autres = t.parametresPaiement && typeof t.parametresPaiement === "object" ? (t.parametresPaiement as Record<string, unknown>) : {};
  await prisma.tenant.update({ where: { id: tenantId }, data: { parametresPaiement: { ...autres, ...v.reglages } } });
  try { (await import("next/cache")).revalidatePath(`/${t.slug}`, "layout"); } catch {}
  return v;
}
