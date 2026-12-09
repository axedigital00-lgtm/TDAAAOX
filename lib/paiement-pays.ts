// Moyens de paiement selon le pays : ce que la boutique accepte (Tenant.parametresPaiement).
// Paiement à la livraison (directe ou via WhatsApp), ou en ligne par Mobile Money si la boutique l'active.
// Utilisable côté serveur et navigateur (aucun accès base ni réseau).
import { MAJORATION_EN_LIGNE } from "./pricing";
import { codePays } from "./devise-convert";

// ─── Réglages du marchand (Paramètres → Moyens de paiement) ────────────────
export type ReglagesPaiement = {
  livraison: boolean;          // paiement à la livraison (commande directe)
  whatsapp: boolean;           // commande via WhatsApp (payée à la livraison)
  livraisonHorsPays: boolean;  // paiement à la livraison pour un client d'un autre pays
  enLigne: boolean;            // paiement en ligne (Mobile Money) des produits physiques
};

export function lireReglagesPaiement(brut: unknown): ReglagesPaiement {
  const p = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const oui = (v: unknown, defaut: boolean) => (typeof v === "boolean" ? v : defaut);
  const r = {
    livraison: oui(p.livraison, true),
    whatsapp: oui(p.whatsapp, true),
    livraisonHorsPays: oui(p.livraisonHorsPays, false),
    enLigne: oui(p.enLigne, false),
  };
  // Jamais aucun moyen : la boutique ne pourrait plus rien vendre.
  if (!r.livraison && !r.whatsapp && !r.enLigne) r.livraison = true;
  return r;
}

// ─── Opérateurs Mobile Money par pays ─────────────────────────────────────
// `branche` : encaissement réellement ouvert sur AXSO. Un opérateur non branché n'est jamais proposé ;
// le jour où Orange Money, Wave… sont ouverts, il suffit de passer `branche` à true.
type Operateur = { nom: string; branche: boolean };
export const OPERATEURS_EN_LIGNE: Record<string, Operateur[]> = {
  CM: [{ nom: "MTN Mobile Money", branche: true }, { nom: "Orange Money", branche: false }],
  CI: [{ nom: "MTN Mobile Money", branche: false }, { nom: "Orange Money", branche: false }, { nom: "Wave", branche: false }],
  SN: [{ nom: "Orange Money", branche: false }, { nom: "Wave", branche: false }],
};

/** Opérateurs ouverts au paiement en ligne dans un pays (code ISO2, ou nom des anciennes boutiques). */
export const operateursEnLigne = (pays: string | null | undefined) =>
  (OPERATEURS_EN_LIGNE[codePays(pays) ?? ""] ?? []).filter((o) => o.branche).map((o) => o.nom);

export type CleMoyen = "livraison" | "whatsapp" | "enLigne";
export type MoyenDisponible = { cle: CleMoyen; libelle: string; explication: string; disponible: boolean; operateurs?: string[] };

/** Tous les moyens de paiement d'une boutique de ce pays, avec une phrase chacun (écran Paramètres et Stella). */
export function moyensDisponibles(pays: string | null | undefined): MoyenDisponible[] {
  const operateurs = operateursEnLigne(pays);
  const pct = Math.round(MAJORATION_EN_LIGNE * 100);
  return [
    { cle: "livraison", libelle: "Paiement à la livraison", disponible: true,
      explication: "Le client paie le livreur en espèces ou par Mobile Money à la réception. Aucune commission." },
    { cle: "whatsapp", libelle: "Commande via WhatsApp", disponible: true,
      explication: "La commande arrive sur votre WhatsApp et se paie à la livraison. Aucune commission." },
    { cle: "enLigne", libelle: "Paiement en ligne (Mobile Money)", disponible: operateurs.length > 0, operateurs,
      explication: operateurs.length
        ? `Le client paie tout de suite par ${operateurs.join(", ")}. +${pct} % de frais de paiement sont ajoutés au prix des articles (vous recevez votre prix) ; l'argent est gardé par AXSO jusqu'à la livraison confirmée par le code, puis versé sur votre portefeuille. Remboursement automatique si la commande est annulée.`
        : "Pas encore disponible dans votre pays : vos clients paient à la livraison." },
  ];
}

/** Moyens proposés à un client pour des produits physiques. */
export function moyensPhysique(r: ReglagesPaiement, p: { paysClient?: string | null; paysBoutique?: string | null }) {
  const memePays = !p.paysClient || !p.paysBoutique || p.paysClient.toUpperCase() === p.paysBoutique.toUpperCase();
  const cod = memePays || r.livraisonHorsPays;
  // En ligne : le client paie avant l'envoi, son pays importe peu ; l'opérateur doit être ouvert dans le pays de la boutique.
  return { livraison: cod && r.livraison, whatsapp: cod && r.whatsapp, enLigne: r.enLigne && operateursEnLigne(p.paysBoutique).length > 0 };
}

/**
 * Contrôles d'un changement de réglages (écran Paramètres et Stella) : paiement en ligne seulement
 * si le pays est couvert, toujours au moins un moyen actif. Renvoie les réglages complets à écrire.
 */
export function validerReglagesPaiement(actuel: unknown, saisie: Partial<ReglagesPaiement>, pays: string | null | undefined): { ok: true; reglages: ReglagesPaiement } | { ok: false; erreur: string } {
  const r = { ...lireReglagesPaiement(actuel) };
  for (const k of ["livraison", "whatsapp", "livraisonHorsPays", "enLigne"] as const) if (typeof saisie[k] === "boolean") r[k] = saisie[k]!;
  if (r.enLigne && !operateursEnLigne(pays).length) return { ok: false, erreur: "Le paiement en ligne n'est pas encore disponible dans le pays de votre boutique." };
  if (!r.livraison && !r.whatsapp && !r.enLigne) return { ok: false, erreur: "Gardez au moins un moyen de paiement." };
  return { ok: true, reglages: r };
}
