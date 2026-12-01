// Rognage carré d'une photo (façon photo de profil) : calculs purs, testés dans tests/rognage.test.ts.
export interface Cadre { x: number; y: number; zoom: number } // décalage du centre en pixels écran, zoom ≥ 1
export const ZOOM_MAX = 4;

/** Échelle qui fait remplir le cadre par l'image au zoom 1. */
export const echelleBase = (l: number, h: number, vue: number) => vue / Math.min(l, h);

/** Garde le cadre toujours rempli : l'image ne peut pas être tirée hors du carré. */
export function borner(c: Cadre, l: number, h: number, vue: number): Cadre {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, c.zoom)), e = echelleBase(l, h, vue) * zoom;
  const mx = Math.max(0, (l * e - vue) / 2), my = Math.max(0, (h * e - vue) / 2);
  return { zoom, x: Math.min(mx, Math.max(-mx, c.x)) || 0, y: Math.min(my, Math.max(-my, c.y)) || 0 };
}

/** Carré de l'image d'origine visible dans le cadre. */
export function zoneSource(c: Cadre, l: number, h: number, vue: number) {
  const b = borner(c, l, h, vue), e = echelleBase(l, h, vue) * b.zoom, cote = vue / e;
  return { sx: Math.max(0, Math.min(l - cote, l / 2 - b.x / e - cote / 2)), sy: Math.max(0, Math.min(h - cote, h / 2 - b.y / e - cote / 2)), cote };
}
