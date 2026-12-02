import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { seoPage } from "@/lib/seo";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = seoPage("/inscription");

// Déjà connecté avec une boutique (retour arrière après l'inscription, bouton « Créer ma boutique »
// du site) : on l'emmène dans sa boutique au lieu de recommencer l'inscription à zéro.
export default async function InscriptionLayout({ children }: { children: React.ReactNode }) {
  const session = await auth().catch(() => null);
  const tenantId = (session?.user as { tenantId?: string } | undefined)?.tenantId;
  // Session d'un compte ou d'une boutique supprimés : on laisse s'inscrire (la nouvelle connexion remplace la session).
  if (tenantId && await prisma.tenant.count({ where: { id: tenantId } }).catch(() => 0)) redirect("/dashboard/ma-boutique");
  return children;
}
