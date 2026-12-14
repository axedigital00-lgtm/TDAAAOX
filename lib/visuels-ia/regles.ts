// Images IA des boutiques : fiche de contexte, emplacements et règles de la file. Pur (tests/visuels-ia.test.ts).
// Aucun métier n'est traité à part : tout part de ce que le marchand a écrit.
import { z } from "zod";

const court = (n: number) => z.string().trim().transform((s) => s.replace(/[<>{}]/g, "").slice(0, n));
const image = z.object({ titre: court(40).default(""), description: court(400).default("") });

/** Fiche produite par l'IA. Tolérante : un champ absent ou mal formé ne bloque jamais une inscription. */
export const schemaFiche = z.object({
  activite: court(200).default(""),
  activiteEn: court(300).default(""), // en anglais, pour le moteur d'images
  ambiance: court(200).default(""),
  aEviter: court(200).default(""),
  banniere: court(400).default(""),
  apropos: court(400).default(""),
  univers: z.array(image).max(8).default([]).transform((l) => l.filter((x) => x.titre && x.description).slice(0, 4)),
  galerie: z.array(court(400)).max(8).default([]).transform((l) => l.filter(Boolean).slice(0, 3)),
  produits: z.record(z.string(), court(400)).default({}),
});
export type Fiche = z.infer<typeof schemaFiche>;

export function lireFiche(brut: unknown): Fiche {
  const r = schemaFiche.safeParse(brut ?? {});
  return r.success ? r.data : schemaFiche.parse({});
}

/** Fiche de secours, sans IA : ce que le marchand a dit, rien de plus. */
export function ficheDeBase(p: { categorie?: string | null; description?: string | null; produits?: string[] }): Fiche {
  const activite = [p.categorie, p.description].filter(Boolean).join(". ").slice(0, 200) || "boutique en ligne";
  return { ...schemaFiche.parse({}), activite, activiteEn: [p.categorie, ...(p.produits ?? []).slice(0, 3), p.description].filter(Boolean).join(", ").slice(0, 300) || "neutral elegant shop interior" };
}

export const FORMAT = { banniere: { largeur: 1344, hauteur: 768 }, large: { largeur: 1344, hauteur: 768 }, carre: { largeur: 1024, hauteur: 1024 }, portrait: { largeur: 832, hauteur: 1024 } } as const;
export const PRODUITS_MAX = 5;
export const NB_GALERIE = 3;

const AMBIANCES = ["warm golden hour daylight", "soft diffused morning light", "bright airy natural light", "dramatic directional studio light", "cozy late afternoon light", "clean minimal daylight"];
const CADRAGES = ["eye-level view", "slightly low angle", "three-quarter view", "close composition with depth of field", "wide composition with negative space"];

/** Choix stable par boutique et emplacement : deux boutiques du même métier n'ont pas la même ambiance. */
export function tirage<T>(liste: readonly T[], graine: string): T {
  let h = 2166136261;
  for (const c of graine) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return liste[(h >>> 0) % liste.length];
}

export interface Tache { cle: string; type: "design" | "produit"; consigne: string; sujet: string; largeur: number; hauteur: number; priorite: number }

/** Toutes les images d'une boutique : 1 bannière, jusqu'à 4 univers, 3 galeries, 1 à-propos, 5 produits (14 au plus). */
export function tachesDeLaBoutique(f: Fiche, b: { tenantId: string; nom: string; pays?: string | null; produits: { id: string; nom: string; categorie?: string | null }[] }): Tache[] {
  const t: Tache[] = [];
  const design = (cle: string, sujet: string, format: { largeur: number; hauteur: number }, priorite: number) => {
    const graine = `${b.tenantId}:${cle}`;
    t.push({ cle, type: "design", sujet, ...format, priorite, consigne: consigneImage(sujet, f, `${tirage(AMBIANCES, graine)}, ${tirage(CADRAGES, graine + "c")}`, b.pays) });
  };
  const scene = f.activiteEn || f.activite;
  design("banniere", f.banniere || scene, FORMAT.banniere, 0);
  f.univers.forEach((u, i) => design(`univers-${i + 1}`, u.description, FORMAT.portrait, 1));
  for (let i = 0; i < NB_GALERIE; i++) design(`galerie-${i + 1}`, f.galerie[i] || scene, i === 1 ? FORMAT.large : FORMAT.portrait, 1);
  design("apropos", f.apropos || scene, FORMAT.carre, 1);
  for (const p of b.produits.slice(0, PRODUITS_MAX)) t.push(tacheProduit(f, b.tenantId, p));
  return t;
}

export function tacheProduit(f: Fiche, tenantId: string, p: { id: string; nom: string; categorie?: string | null }): Tache {
  const sujet = f.produits[p.nom] || [p.nom, p.categorie].filter(Boolean).join(", ");
  return {
    cle: `produit:${p.id}`, type: "produit", sujet, ...FORMAT.carre, priorite: 0,
    consigne: `Professional e-commerce product photo of ${sujet}. Single product, plain light background, ${tirage(["soft studio light", "natural window light", "bright even light"], tenantId + p.id)}, sharp details. No text, no logo, no watermark, no people unless worn.`,
  };
}

function consigneImage(sujet: string, f: Fiche, style: string, pays?: string | null) {
  return `Photorealistic photo: ${sujet}. Only show things related to: ${f.activiteEn || f.activite}.${f.ambiance ? ` Mood: ${f.ambiance}.` : ""} ${style}.${pays ? ` Any people shown are from ${pays}.` : ""}${f.aEviter ? ` Do not show: ${f.aEviter}.` : ""} No text, no logo, no watermark, no signs, no sparkle or star icons.`;
}

/** Dernier essai : consigne courte, moins de risques d'image ratée. */
export const consigneSimple = (sujet: string) => `Clear simple photo of ${sujet}, plain background, soft light, no text, no logo.`;

export const ESSAIS_MAX = 3;
export const VERROU_MS = 4 * 60_000;

/** Date du prochain essai : quelques minutes entre deux, le lendemain (UTC) quand les essais ou le quota sont épuisés. */
export function prochainEssai(cas: "essai" | "lendemain", maintenant = new Date()): Date {
  if (cas === "essai") return new Date(maintenant.getTime() + 2 * 60_000);
  const d = new Date(maintenant); d.setUTCHours(24, 5, 0, 0);
  return d;
}

/** « YES »/« NO » (ou oui/non) au début de la réponse ; null si illisible. */
export function lireVerdict(reponse: string): boolean | null {
  const m = reponse.trim().match(/\b(yes|oui|no|non)\b/i);
  return m ? /yes|oui/i.test(m[1]) : null;
}

/** Produit : le bon objet. Décor : seulement pas un autre métier (il illustre la boutique, il ne vend rien). */
export const questionVerification = (type: string, sujet: string, activite: string) =>
  type === "produit"
    ? `Is the main subject of this image the same kind of object as: ${sujet}? Ignore brand, colour and quality claims. Answer NO if it is another kind of object, if it is clearly deformed, or if large unreadable text is visible. Answer only YES or NO.`
    : `Could this image decorate the website of a shop selling: ${activite}? Answer NO only if it clearly shows another trade or unrelated products, or if it is broken or deformed. Answer only YES or NO.`;

/** Au-delà, une image pas encore créée laisse place à l'image de base du design. */
export const ATTENTE_MAX_MS = 20 * 60_000;

/** Ce qu'on montre : l'image, un fond le temps de la génération, ou l'image de base si les modèles ne répondent plus. */
export function affichage(v: { statut: string; url: string | null; essais: number; createdAt: Date; prochainEssaiAt: Date } | null, moteurPret: boolean, maintenant = new Date()): "image" | "fond" | "base" {
  if (v?.url) return "image";
  if (!v || !moteurPret || v.statut === "echec") return "base";
  if (v.prochainEssaiAt.getTime() - maintenant.getTime() > 10 * 60_000) return "base"; // reporté au lendemain
  return maintenant.getTime() - v.createdAt.getTime() > ATTENTE_MAX_MS ? "base" : "fond";
}
