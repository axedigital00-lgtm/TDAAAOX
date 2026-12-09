import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { seoPage } from "@/lib/seo";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { paysVisiteur } from "@/lib/devise-visiteur";
import { FormulaireLivreur } from "./FormulaireLivreur";

export const metadata: Metadata = seoPage("/inscription/livreur");

// Pays du visiteur (cookie ou détection IP) → exemple de numéro avec le bon indicatif.
// ?agence=<id> : lien d'invitation d'une agence de livraison (espace /agence › Livreurs).
export default async function InscriptionLivreurPage({ searchParams }: { searchParams: Promise<{ agence?: string }> }) {
  if ((await auth())?.user) redirect("/transporteur");
  const id = (await searchParams).agence?.slice(0, 40);
  const agence = id ? await prisma.fournisseurLogistique.findFirst({ where: { id, type: "societe", suspendu: false }, select: { id: true, nom: true } }) : null;
  return <FormulaireLivreur pays={await paysVisiteur()} agence={agence} />;
}
