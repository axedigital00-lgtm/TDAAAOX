import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { paysVisiteur } from "@/lib/devise-visiteur";
import { FormulaireLivreur } from "../livreur/FormulaireLivreur";

export const metadata: Metadata = { title: "Inscrire mon agence de livraison · AXSO" };

// Même parcours que l'inscription livreur, ouvert sur « Agence de livraison ».
export default async function InscriptionAgencePage() {
  if ((await auth())?.user) redirect("/agence");
  return <FormulaireLivreur pays={await paysVisiteur()} typeInitial="societe" />;
}
