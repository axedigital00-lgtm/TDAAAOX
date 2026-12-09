// Règles de prix et décisions de la synchro fournisseurs (dropshipping), à la manière
// de DSers / AutoDS : prix de vente calculé depuis le coût, arrondi psychologique,
// prix barré, marge minimum, rupture. Module PUR (aucun accès base), importable côté
// client pour l'exemple en direct de la fiche fournisseur.

export type ModeMarge = "pourcentage" | "fixe";
/** Palier : s'applique quand le coût est inférieur ou égal à `jusqua`. */
export interface Palier { jusqua: number; mode: ModeMarge; valeur: number }

export interface ReglesPrix {
  margeMode: ModeMarge;
  margeAuto: number; // fraction du coût (0.3 = +30 %)
  margeFixe: number | null;
  paliers: Palier[];
  arrondiPrix: string | null; // terminaison, ex. "900" ; null = entier supérieur
  prixBarrePct: number | null; // fraction (0.2 = prix barré 20 % au-dessus) ; null = aucun
}

export interface ReglesSynchro extends ReglesPrix {
  prixAuto: boolean;
  stockAuto: boolean;
  actionRupture: "masquer" | "stock0" | "prevenir";
  margeMin: number; // fraction du prix de vente
}

/** Offre lue chez un fournisseur : coût unitaire dans sa devise, stock (null = inconnu). */
export interface Offre { ref: string; cout: number; devise: string; stock: number | null }

/** Connecteur fournisseur minimal : CJ aujourd'hui (lib/fournisseurs/cj.ts), AliExpress demain. */
export interface LecteurOffres { lireOffres(refs: string[]): Promise<Offre[]> }

/** Écart de coût en dessous duquel rien n'est signalé (les taux de change bougent chaque jour). */
export const SEUIL_ECART_COUT = 0.02;

/** Lit les paliers enregistrés (JSON) en ne gardant que les lignes valides, triés par coût. */
export function lirePaliers(brut: unknown): Palier[] {
  if (!Array.isArray(brut)) return [];
  return brut
    .filter((p): p is Palier => !!p && Number(p.jusqua) > 0 && Number(p.valeur) >= 0 && (p.mode === "pourcentage" || p.mode === "fixe"))
    .map((p) => ({ jusqua: Number(p.jusqua), mode: p.mode, valeur: Number(p.valeur) }))
    .sort((a, b) => a.jusqua - b.jusqua);
}

/**
 * Arrondi psychologique VERS LE HAUT : le prix finit par `fin` (ex. "900" → 12 900),
 * jamais en dessous du prix calculé, donc jamais de marge rognée.
 */
export function arrondirPrix(prix: number, fin: string | null): number {
  if (!fin || !/^\d{1,6}$/.test(fin)) return Math.ceil(prix - 1e-9);
  const pas = 10 ** fin.length;
  let r = Math.floor(prix / pas) * pas + Number(fin);
  if (r < prix - 1e-9) r += pas;
  return r;
}

/** Prix de vente (et prix barré éventuel) d'un coût selon les règles du fournisseur. */
export function prixDeVente(cout: number, r: ReglesPrix): { prix: number; prixCompare: number | null } {
  const palier = r.paliers.find((p) => cout <= p.jusqua);
  const mode = palier?.mode ?? r.margeMode;
  const valeur = palier ? palier.valeur : mode === "fixe" ? r.margeFixe ?? 0 : r.margeAuto;
  const brut = mode === "fixe" ? cout + valeur : cout * (1 + valeur);
  const prix = arrondirPrix(brut, r.arrondiPrix);
  const prixCompare = r.prixBarrePct && r.prixBarrePct > 0 ? arrondirPrix(prix * (1 + r.prixBarrePct), r.arrondiPrix) : null;
  return { prix, prixCompare };
}

/** Marge sur le prix de vente (0.25 = 25 %). Prix nul : -Infinity (toujours sous le seuil). */
export const marge = (prix: number, cout: number) => (prix > 0 ? (prix - cout) / prix : -Infinity);

/** Coût converti dans la devise de la boutique (taux « 1 XAF = x devise ») ; null si un taux manque. */
export function convertirCout(cout: number, de: string, vers: string, taux: Record<string, number>): number | null {
  if (de === vers) return cout;
  if (!taux[de] || !taux[vers]) return null;
  return Math.round((cout / taux[de]) * taux[vers] * 100) / 100;
}

export interface EtatProduit {
  prix: number;
  prixCompare: number | null;
  actif: boolean;
  prixFournisseur: number | null;
  stockFournisseur: number | null;
  pauseFournisseur: string | null;
  /** Prix fixé dans AXSO Sourcing : jamais recalculé automatiquement. */
  protege: boolean;
}

export interface Decision {
  coutChange: boolean;
  prixPropose: number;
  prixComparePropose: number | null;
  /** Marge au prix ACTUEL avec le nouveau coût. */
  margeActuelle: number;
  /** Champs du produit à écrire. */
  maj: Partial<{ prix: number; prixCompare: number | null; stock: number; actif: boolean; pauseFournisseur: string | null; prixFournisseur: number; stockFournisseur: number }>;
  /** Ligne d'historique à créer (null = rien de notable). */
  statut: "en_attente" | "applique" | "info" | null;
  /** Motif d'alerte au marchand (null = pas de notification). */
  alerte: "cout" | "marge" | "rupture" | "retour" | null;
}

/**
 * Ce que la synchro fait d'une offre lue chez le fournisseur.
 * - Prix : réécrit seulement si `prixAuto` est actif et le produit non protégé ; sinon
 *   le nouveau prix est PROPOSÉ (statut en_attente) et attend l'accord du marchand.
 * - Marge sous le minimum : produit mis en pause, jamais vendu à perte.
 * - Rupture : selon `actionRupture` ; une pause posée par la synchro est levée par elle seule.
 */
export function deciderChangement(p: EtatProduit, r: ReglesSynchro, cout: number, stock: number | null): Decision {
  const maj: Decision["maj"] = {};
  const coutChange = p.prixFournisseur === null || p.prixFournisseur <= 0 || Math.abs(cout - p.prixFournisseur) / p.prixFournisseur >= SEUIL_ECART_COUT;
  const { prix: prixPropose, prixCompare: prixComparePropose } = prixDeVente(cout, r);
  let statut: Decision["statut"] = null;
  let alerte: Decision["alerte"] = null;
  let prix = p.prix;

  if (coutChange) {
    maj.prixFournisseur = cout;
    if (prixPropose !== p.prix) {
      if (r.prixAuto && !p.protege) {
        prix = maj.prix = prixPropose;
        // Sans prix barré automatique, un ancien prix barré devenu inférieur au prix est retiré.
        if (prixComparePropose !== null) maj.prixCompare = prixComparePropose;
        else if (p.prixCompare !== null && p.prixCompare <= prixPropose) maj.prixCompare = null;
        statut = "applique";
      } else {
        statut = "en_attente";
        alerte = "cout";
      }
    } else statut = "info";
  }

  // Pause : une seule à la fois ; la marge l'emporte sur la rupture.
  const sousMarge = marge(prix, cout) < r.margeMin;
  const rupture = stock !== null && stock <= 0;
  const stockChange = stock !== null && stock !== p.stockFournisseur;
  if (stock !== null && stockChange) maj.stockFournisseur = stock;
  if (stock !== null && r.stockAuto) maj.stock = Math.max(0, stock);

  let pause: string | null = sousMarge ? "marge" : rupture && r.actionRupture === "masquer" ? "rupture" : null;
  if (rupture && r.actionRupture === "stock0") maj.stock = 0;
  // Produit désactivé par le marchand lui-même : la synchro n'y touche pas.
  if (!p.actif && !p.pauseFournisseur) pause = null;
  if (pause !== p.pauseFournisseur && (p.actif || p.pauseFournisseur)) {
    maj.pauseFournisseur = pause;
    maj.actif = pause === null;
  }

  if (sousMarge && (maj.pauseFournisseur === "marge" || coutChange)) alerte = "marge";
  else if (rupture && stockChange && (p.stockFournisseur === null || p.stockFournisseur > 0)) alerte ??= "rupture";
  else if (!rupture && stockChange && p.stockFournisseur !== null && p.stockFournisseur <= 0) alerte ??= "retour";
  if (alerte && !statut) statut = "info";

  return { coutChange, prixPropose, prixComparePropose, margeActuelle: marge(p.prix, cout), maj, statut, alerte };
}

// ─── Import de prix (fichier ou flux CSV) ─────────────────────────────────────

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const COL_REF = ["sku", "ref", "reference", "referencefournisseur", "refproduit", "vid", "variantsku", "code"];
const COL_COUT = ["cout", "prix", "prixachat", "prixfournisseur", "price", "cost", "sellprice", "prixunitaire"];
const COL_STOCK = ["stock", "quantite", "qte", "inventory", "inventaire", "disponible"];

const nombre = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = String(v ?? "").replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  // « 1.234,50 » ou « 1,234.50 » : le dernier séparateur est la décimale ; « 12.500 » ou
  // « 12,500 » (un seul séparateur suivi de 3 chiffres) : séparateur de milliers.
  if (/^-?\d{1,3}([.,])\d{3}$/.test(s)) return Number(s.replace(/[.,]/, ""));
  const d = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  const n = d < 0 ? Number(s) : Number(s.slice(0, d).replace(/[.,]/g, "") + "." + s.slice(d + 1));
  return s === "" ? NaN : n;
};

/**
 * Lignes d'un tableur de prix fournisseur → offres. Colonnes reconnues sans accent ni casse :
 * SKU / Référence, Prix / Coût, Stock (facultatif). Les lignes illisibles sont renvoyées à part.
 */
export function lignesPrixFournisseur(lignes: Record<string, unknown>[]): { offres: Omit<Offre, "devise">[]; erreurs: string[] } {
  const offres: Omit<Offre, "devise">[] = [];
  const erreurs: string[] = [];
  if (!lignes.length) return { offres, erreurs: ["Fichier vide."] };
  const cles = Object.keys(lignes[0]);
  const trouver = (noms: string[]) => noms.map((n) => cles.find((c) => sansAccent(c) === n)).find(Boolean);
  const [cRef, cCout, cStock] = [trouver(COL_REF), trouver(COL_COUT), trouver(COL_STOCK)];
  if (!cRef || !cCout) return { offres, erreurs: ["Colonnes introuvables : il faut au moins « SKU » (ou « Référence ») et « Prix » (ou « Coût »)."] };
  lignes.forEach((l, i) => {
    const ref = String(l[cRef] ?? "").trim();
    const cout = nombre(l[cCout]);
    const brutStock = cStock ? String(l[cStock] ?? "").trim() : "";
    const stock = brutStock === "" ? null : Math.floor(nombre(brutStock));
    if (!ref) return erreurs.push(`Ligne ${i + 2} : référence vide.`);
    if (!(cout > 0)) return erreurs.push(`Ligne ${i + 2} (${ref}) : prix illisible.`);
    if (stock !== null && !Number.isFinite(stock)) return erreurs.push(`Ligne ${i + 2} (${ref}) : stock illisible.`);
    offres.push({ ref, cout, stock });
  });
  return { offres, erreurs };
}
