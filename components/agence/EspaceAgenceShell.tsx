"use client";
// Cadre de l'espace agence de livraison (/agence) : même cadre que l'espace affilié.
import { Building2, Map, Truck, Users, Wallet } from "lucide-react";
import { EspaceAffilieShell, type Onglet } from "@/components/affilie/EspaceAffilieShell";

const ONGLETS: Onglet[] = [
  { href: "/agence", label: "Courses", Icon: Truck },
  { href: "/agence/livreurs", label: "Livreurs", Icon: Users },
  { href: "/agence/carte", label: "Carte", Icon: Map },
  { href: "/agence/gains", label: "Gains", Icon: Wallet },
  // Profil, documents, zones, tarifs et contrat : portail transporteur existant.
  { href: "/transporteur", label: "Profil", Icon: Building2 },
];

export function EspaceAgenceShell({ nom, children }: { nom: string; children: React.ReactNode }) {
  return <EspaceAffilieShell nom={nom} onglets={ONGLETS} tag="Agence">{children}</EspaceAffilieShell>;
}
