// Bannière en diaporama des designs dont la carte de bannière porte des points
// de diapositive (ZENITH, BAZAR, KOLA, PRISME, ROSÉE : `.hero-card` + `.hero-dots`
// ou `.dots`). Réglages enregistrés dans la config de la section
// (section.config.diaporama, themeConfig.builderTree) ; rien d'enregistré =
// valeurs par défaut : la bannière actuelle puis 2 produits phares de la boutique.
// Défilement côté navigateur : components/storefront/DiaporamaDesign.tsx.
import type { BlockNode } from "./theme-config";
import { truncate } from "./utils";

export interface Diapo {
  id: string;
  origine?: boolean; // la bannière du design (textes et image modifiés directement dans l'aperçu)
  image?: string;
  surtitre?: string;
  titre?: string;
  texte?: string;
  bouton?: string;
  lien?: string; // chemin dans la boutique (« /produits/… ») ou adresse complète
}

export interface Diaporama {
  auto?: boolean;
  vitesse?: number; // secondes
  fleches?: boolean;
  points?: boolean;
  diapos?: Diapo[]; // absent : diapositives automatiques
}

/** Prêt pour le navigateur (liens résolus) : posé en data-axs-diaporama sur la section. */
export type DiaporamaVitrine = Required<Omit<Diaporama, "diapos">> & { diapos: Diapo[] };

export const VITESSES = [4, 6, 8, 10];
export const DIAPORAMA_DEFAUT: Required<Omit<Diaporama, "diapos">> = { auto: true, vitesse: 6, fleches: true, points: true };

const RE_CARTE = /class="hero-card"/;
const RE_POINTS = /class="(?:hero-dots|dots)"/;

const htmlDe = (n: BlockNode): string => (n.type === "embed-html" ? String(n.config?.html ?? "") : (n.children ?? []).map(htmlDe).join(""));

/** Section de design dont la bannière a des points de diapositive. */
export const aDiaporama = (section: BlockNode) => {
  const html = htmlDe(section);
  return RE_CARTE.test(html) && RE_POINTS.test(html);
};

type ProduitSource = { id: string; nom: string; images: string[]; categorie?: string | null; description?: string | null; featured?: boolean };
type CollectionSource = { slug: string; nom: string; imageUrl?: string | null };

const texteBrut = (t?: string | null) => (t ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** Diapositives par défaut : la bannière, puis 2 produits phares (sinon récents) ou collections avec image. */
export function diaposParDefaut(produits: ProduitSource[], collections: CollectionSource[] = []): Diapo[] {
  const avecImage = produits.filter((p) => p.images?.[0]);
  const tries = [...avecImage.filter((p) => p.featured), ...avecImage.filter((p) => !p.featured)];
  const depuisProduits: Diapo[] = tries.map((p) => ({
    id: `produit-${p.id}`,
    image: p.images[0],
    surtitre: p.categorie?.trim() || "À découvrir",
    titre: p.nom,
    texte: truncate(texteBrut(p.description), 120),
    bouton: "Voir le produit",
    lien: `/produits/${p.id}`,
  }));
  const depuisCollections: Diapo[] = collections.filter((c) => c.imageUrl).map((c) => ({
    id: `collection-${c.slug}`,
    image: c.imageUrl!,
    surtitre: "Collection",
    titre: c.nom,
    bouton: "Découvrir",
    lien: `/collections/${c.slug}`,
  }));
  return [{ id: "origine", origine: true }, ...[...depuisProduits, ...depuisCollections].slice(0, 2)];
}

export function resoudreDiaporama(d: Diaporama | undefined, defaut: Diapo[], lien: (l?: string) => string | undefined): DiaporamaVitrine {
  const diapos = d?.diapos?.length ? d.diapos : defaut;
  return {
    auto: d?.auto ?? DIAPORAMA_DEFAUT.auto,
    vitesse: VITESSES.includes(Number(d?.vitesse)) ? Number(d!.vitesse) : DIAPORAMA_DEFAUT.vitesse,
    fleches: d?.fleches ?? DIAPORAMA_DEFAUT.fleches,
    points: d?.points ?? DIAPORAMA_DEFAUT.points,
    diapos: diapos.map((x) => (x.origine ? { id: x.id, origine: true } : { ...x, lien: lien(x.lien) })),
  };
}
