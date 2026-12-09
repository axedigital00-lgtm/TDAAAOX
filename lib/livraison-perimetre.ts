// Qui peut livrer quoi — règles pures (testées dans tests/agences-livraison.test.ts).
// Trois types de livreur, déduits de la fiche (pas de colonne « type ») :
//   boutique    : Livreur.tenantId = la boutique (créé par le marchand) ;
//   agence      : Livreur.agenceId = une agence de livraison (FournisseurLogistique type societe) ;
//   independant : ni boutique ni agence, inscrit seul et validé par AXSO.
// Un livreur suspendu ou en attente (actif false) n'est jamais assignable.

export type LivreurPerimetre = { tenantId: string | null; agenceId: string | null; actif: boolean };
export type TypeLivreur = "boutique" | "agence" | "independant";

export const typeLivreur = (l: Pick<LivreurPerimetre, "tenantId" | "agenceId">): TypeLivreur =>
  l.tenantId ? "boutique" : l.agenceId ? "agence" : "independant";

/** Une boutique assigne ses livreurs ou un indépendant ; un livreur d'agence passe par son agence. */
export const assignableParBoutique = (l: LivreurPerimetre, tenantId: string) =>
  l.actif && (l.tenantId === tenantId || typeLivreur(l) === "independant");

/** Une agence n'assigne que ses propres livreurs. */
export const assignableParAgence = (l: LivreurPerimetre, agenceId: string) =>
  l.actif && !l.tenantId && l.agenceId === agenceId;

// Mêmes règles en filtre Prisma, pour les listes.
export const whereLivreursBoutique = (tenantId: string) => ({ actif: true, OR: [{ tenantId }, { tenantId: null, agenceId: null }] });
export const whereLivreursAgence = (agenceId: string) => ({ actif: true, tenantId: null, agenceId });

/** Agence à qui une boutique peut confier une course : vérifiée par AXSO et non suspendue. */
export const agenceAcceptable = (f: { type: string; statutLegal: string; suspendu: boolean }) =>
  f.type === "societe" && f.statutLegal === "verifie" && !f.suspendu;
export const WHERE_AGENCES_OUVERTES = { type: "societe", statutLegal: "verifie", suspendu: false } as const;

// ─── Réglage par défaut du marchand (Tenant.parametresLivraison.livreurDefaut) ───
export type LivreurDefaut = { mode: "moi_meme" } | { mode: "livreur"; livreurId: string } | { mode: "agence"; agenceId: string };

export function lireLivreurDefaut(parametresLivraison: unknown): LivreurDefaut {
  const d = (parametresLivraison as any)?.livreurDefaut;
  if (d?.mode === "livreur" && typeof d.livreurId === "string" && d.livreurId) return { mode: "livreur", livreurId: d.livreurId };
  if (d?.mode === "agence" && typeof d.agenceId === "string" && d.agenceId) return { mode: "agence", agenceId: d.agenceId };
  return { mode: "moi_meme" };
}
