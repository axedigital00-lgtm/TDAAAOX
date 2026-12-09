// Variantes choisies sur la vitrine — module pur (client et serveur).
// Une valeur par groupe (« Taille », « Couleur »…), libellé de ligne de commande
// « Taille: M · Couleur: Rouge » ; une seule variante garde le format historique
// « Taille: M ». Chaque valeur a son propre stock (modèle Variante) : une ligne
// à plusieurs groupes sort une unité de chacune (lib/stock.ts).

export const SEP_VARIANTES = " · ";

type V = { nom: string; valeur: string };


/** « Taille: M · Couleur: Rouge » → [{Taille, M}, {Couleur, Rouge}] ; null si mal formé. */
export function lireVariantes(libelle: string): V[] | null {
  const parts = libelle.split(SEP_VARIANTES).map((p) => {
    const i = p.indexOf(": ");
    return i < 0 ? null : { nom: p.slice(0, i), valeur: p.slice(i + 2) };
  });
  return parts.every(Boolean) ? (parts as V[]) : null;
}

/** Groupes de variantes d'un produit, dans l'ordre où le marchand les a créés. */
export function groupesVariantes(variantes: V[]): string[] {
  return [...new Set(variantes.map((v) => v.nom))];
}


