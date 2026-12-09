import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { agenceDuCompte } from "@/lib/agences-livraison";

// Agence du compte connecté. Chaque page l'appelle : Next exécute la page en même temps
// que le layout, la redirection du layout ne suffit pas à la protéger.
export const agenceConnectee = cache(async () => {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) redirect("/connexion?callbackUrl=/agence");
  const agence = await agenceDuCompte(userId);
  if (!agence) redirect("/transporteur"); // compte sans profil d'agence : il le complète d'abord
  return { userId, agence };
});
