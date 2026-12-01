// Règles du moteur d'images (pures, testées dans tests/visuels-ia.test.ts).
/** Coûts mesurés le 30/11/2026 (en-tête cf-ai-neurons). */
export const UNITES = { "flux-2-klein-4b": 105, "flux-1-schnell": 173 } as const;
/** 10 000 gratuites par jour : on s'arrête avant. */
export const PLAFOND_UNITES = 9_500;
export const IMAGES_MAX_PAR_BOUTIQUE = 30;

/** Dimensions acceptées : multiples de 64, de 256 à 1344, proportions gardées. */
export function dimensions(largeur = 1024, hauteur = 1024) {
  const l = Number(largeur) > 0 ? Number(largeur) : 1024, h = Number(hauteur) > 0 ? Number(hauteur) : 1024;
  const k = Math.min(1, 1344 / Math.max(l, h));
  const borne = (n: number) => Math.min(1344, Math.max(256, Math.round((n * k) / 64) * 64));
  return { largeur: borne(l), hauteur: borne(h) };
}
