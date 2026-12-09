import { redirect } from "next/navigation";

// Plus de page « Stella seule » : Stella vit dans la bulle en bas de l'écran (panneau à droite).
// /dashboard mène au tableau de bord ; une demande ?axia=… y est transmise, la bulle l'ouvre.
export default async function DashboardHomePage({ searchParams }: { searchParams: Promise<{ axia?: string }> }) {
  const { axia } = await searchParams;
  redirect(axia ? `/dashboard/accueil?axia=${encodeURIComponent(axia)}` : "/dashboard/accueil");
}
