// Où en est chaque marchand sur la plateforme : un seul segment par marchand, du plus engagé au moins
// engagé. Pur (tests/command-center-segments.test.ts).
import type { Marchand } from "./types";

export const SEGMENTS = ["inscrit", "preparation", "actif", "vend", "inactif", "suspendu"] as const;
export type Segment = (typeof SEGMENTS)[number];
export const NOM_SEGMENT: Record<Segment, { nom: string; aide: string }> = {
  inscrit: { nom: "Juste inscrits", aide: "Aucun produit ajouté" },
  preparation: { nom: "En préparation", aide: "Des produits, boutique pas en ligne" },
  actif: { nom: "Actifs", aide: "En ligne et actifs depuis 30 jours, sans vente" },
  vend: { nom: "Vendent", aide: "Au moins une commande en 30 jours" },
  inactif: { nom: "Inactifs", aide: "Rien depuis plus de 30 jours" },
  suspendu: { nom: "Suspendus", aide: "Boutique suspendue" },
};

export function segmentDe(m: Pick<Marchand, "actif" | "nbProduits" | "suspendu">, s: { commandes30: number; joursInactif: number }): Segment {
  if (m.suspendu) return "suspendu";
  if (s.commandes30 > 0) return "vend";
  if (s.joursInactif > 30) return "inactif";
  if (!m.nbProduits) return "inscrit";
  return m.actif ? "actif" : "preparation";
}
