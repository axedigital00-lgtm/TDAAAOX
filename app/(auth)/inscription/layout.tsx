import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { seoPage } from "@/lib/seo";
import { auth } from "@/lib/auth";

export const metadata: Metadata = seoPage("/inscription");

// Déjà connecté avec une boutique (retour arrière après l'inscription, bouton « Créer ma boutique »
// du site) : on l'emmène dans sa boutique au lieu de recommencer l'inscription à zéro.
export default async function InscriptionLayout({ children }: { children: React.ReactNode }) {
  const session = await auth().catch(() => null);
  if ((session?.user as { tenantId?: string } | undefined)?.tenantId) redirect("/dashboard/ma-boutique");
  return children;
}
