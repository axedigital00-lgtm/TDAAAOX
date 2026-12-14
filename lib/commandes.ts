// Valeurs de Commande.paiementStatut — une seule définition pour toute l'app
// (vitrine, caisse, factures, tableaux de bord, admin). Une vente compte dans le
// CA tant que son paiement est PAYE ; un remboursement la fait sortir partout.
export const PAIEMENT = {
  ATTENTE: "pending",
  PAYE: "completed",
  ECHOUE: "failed",
  REMBOURSE: "refunded",
  // Remboursement en ligne demandé sans réponse claire (délai dépassé) : peut-être exécuté.
  // Jamais relancé à l'aveugle (lib/remboursement.ts). Anciennes commandes payées en ligne.
  EN_REMBOURSEMENT: "refunding",
} as const;

// Payées en ligne : « pawapay » (Mobile Money, numérique et physique) ; anciennes « notchpay » et
// « en_attente » gardées pour l'historique. Toute autre méthode (whatsapp_cod, direct_cod, caisse…) est encaissée hors d'Axso.
export const METHODES_EN_LIGNE = ["pawapay", "notchpay", "en_attente"];

/** Paiement en ligne attendu mais pas reçu : la commande ne peut ni avancer ni être marquée payée. */
export const paiementEnLigneNonRecu = (c: { methodePaiement: string; paiementStatut: string }) =>
  METHODES_EN_LIGNE.includes(c.methodePaiement) && (c.paiementStatut === PAIEMENT.ATTENTE || c.paiementStatut === PAIEMENT.ECHOUE);

/** À la livraison, seule une commande encaissée hors ligne (COD…) devient payée. */
export const payeeALaLivraison = (c: { methodePaiement: string; paiementStatut: string }) =>
  c.paiementStatut !== PAIEMENT.PAYE && !METHODES_EN_LIGNE.includes(c.methodePaiement) && c.methodePaiement !== "facture_terme"; // à terme : encaissée plus tard (lib/commerce/devis.ts)

// Valeurs de Commande.canal : d'où vient la vente. Une vente en caisse est une
// Commande comme les autres (stock, retours, factures, analytics) sur le canal
// "pos" — c'est LE marqueur des ventes de caisse (l'ancien, le client fictif
// "pos@local", ne sert plus qu'à reconnaître les ventes d'avant le POS 2.0).
/**
 * Chiffre d'affaires du marchand pour une commande : le prix de ses produits, moins la réduction ;
 * sans les frais de livraison ni la majoration Axso ajoutée au paiement en ligne (Commande.tauxCommission).
 */
export function caMarchand(c: { montantSousTotal: number; montantReduction?: number | null; tauxCommission?: number | null; methodePaiement?: string | null }): number {
  return prixMarchand(Math.max(0, c.montantSousTotal - (c.montantReduction ?? 0)), c);
}

/** Montant de produits tel que le marchand l'a fixé : majoration Axso du paiement en ligne retirée (sous-total, remise, ligne). */
export function prixMarchand(montant: number, c: { tauxCommission?: number | null; methodePaiement?: string | null }): number {
  const majoration = METHODES_EN_LIGNE.includes(c.methodePaiement ?? "") ? c.tauxCommission ?? 0 : 0;
  return Math.round((montant / (1 + majoration)) * 100) / 100;
}

/** Champs de Commande nécessaires à caMarchand / prixMarchand. */
export const CHAMPS_CA = { montantSousTotal: true, montantReduction: true, tauxCommission: true, methodePaiement: true } as const;

export const CANAL = {
  EN_LIGNE: "en_ligne",
  POS: "pos",
} as const;

// Client inactif : a déjà commandé, mais aucune commande depuis `jours` jours
// (filtre Prisma sur Client — jamais la date d'inscription).
export function clientsInactifs(jours: number) {
  const depuis = new Date(Date.now() - jours * 86400000);
  return { AND: [{ commandes: { some: {} } }, { commandes: { none: { createdAt: { gte: depuis } } } }] };
}


/** Fin d'accès : la durée choisie par le marchand sur le produit, sinon à vie (null). */
export function finAcces(jours: number | null | undefined): Date | null {
  return jours ? new Date(Date.now() + jours * 86400 * 1000) : null;
}

/** Options d'un produit digital, stockées en JSON dans instructionsTelechargement. */
export function metaDigital(raw: string | null | undefined): Record<string, any> {
  try {
    if (raw?.startsWith("{")) return JSON.parse(raw);
  } catch {}
  return {};
}

// Source unique de vérité pour les transitions de statut d'une commande.
// Utilisé par app/api/commandes/[id]/statut/route.ts et app/api/retours/route.ts
// pour éviter que Commande.statut et Commande.livraisonStatut divergent.

// Commandes qui occupent encore un livreur (assignées, pas encore livrées ni annulées)
export const STATUTS_COURSE_ACTIVE = ["confirmee", "en_preparation", "expediee", "tentative_echouee"];

export const TRANSITIONS_VALIDES: Record<string, string[]> = {
  en_attente:        ["confirmee", "annulee"],
  confirmee:         ["en_preparation", "expediee", "annulee"],
  en_preparation:    ["expediee", "annulee"],
  expediee:          ["livree", "tentative_echouee", "annulee"],
  // Replanification : le livreur retente, ou le marchand annule après échecs répétés
  tentative_echouee: ["expediee", "livree", "annulee"],
  livree:             [],
  annulee:            [],
};

// Commande.statut -> Commande.livraisonStatut, écrit dans la même transaction
// que Commande.statut pour que les deux champs ne divergent jamais.
export const LIVRAISON_STATUT_MAP: Record<string, string> = {
  en_attente:        "non_expediee",
  confirmee:         "non_expediee",
  en_preparation:    "en_preparation",
  expediee:          "expediee",
  tentative_echouee: "tentative_echouee",
  livree:            "livree",
};

export function livraisonStatutPour(statut: string): string | undefined {
  return LIVRAISON_STATUT_MAP[statut];
}
