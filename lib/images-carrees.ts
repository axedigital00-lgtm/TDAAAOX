// Photos produit du catalogue : tous les formats sont acceptés. La grille du
// catalogue affiche des carrés : le marchand peut rogner une photo non carrée, sinon elle est
// placée entière au centre d'un carré blanc avant l'envoi. Les photos trop
// grandes sont réduites, ce qui accélère l'envoi depuis un téléphone.
// Si la photo ne peut pas être lue par le navigateur, elle part telle quelle :
// rien ne doit bloquer l'ajout d'un produit. Navigateur uniquement.

// 1200 px suffit au zoom des fiches ; avec 0,82 une photo pèse ~150-300 Ko au lieu de 1 à 4 Mo,
// ce qui compte sur les connexions mobiles (l'envoi est limité par le débit montant).
import { televerser } from "./televerser";

const COTE_MAX = 1200;
const QUALITE = 0.82;
const POIDS_OK = 350 * 1024;

export const estCarre = (l: number, h: number) => l > 0 && h > 0 && Math.abs(l - h) <= 0.02 * Math.max(l, h);

/** Dimensions réelles d'une image (fichier ou URL). */
export function dimensions(src: File | string): Promise<{ l: number; h: number }> {
  return new Promise((ok, ko) => {
    const url = typeof src === "string" ? src : URL.createObjectURL(src);
    const img = new Image();
    img.onload = () => { ok({ l: img.naturalWidth, h: img.naturalHeight }); if (typeof src !== "string") URL.revokeObjectURL(url); };
    img.onerror = () => ko(new Error("Image illisible"));
    img.src = url;
  });
}

function charger(f: File): Promise<HTMLImageElement> {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { ok(img); URL.revokeObjectURL(url); };
    img.onerror = () => { ko(new Error("Image illisible")); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/** Met la photo au carré (entière, centrée, fond blanc) et la réduit si besoin. Rend le fichier d'origine en cas d'échec. */
export async function preparerPhoto(f: File): Promise<File> {
  if (f.type === "image/gif") return f; // animation conservée
  try {
    const img = await charger(f);
    const l = img.naturalWidth, h = img.naturalHeight;
    if (!l || !h) return f;
    if (estCarre(l, h) && Math.max(l, h) <= COTE_MAX && f.size <= POIDS_OK && f.type !== "image/heic") return f;
    const cote = Math.min(COTE_MAX, Math.max(l, h));
    const echelle = cote / Math.max(l, h);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = cote;
    const ctx = canvas.getContext("2d");
    if (!ctx) return f;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cote, cote);
    const dl = Math.round(l * echelle), dh = Math.round(h * echelle);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, Math.round((cote - dl) / 2), Math.round((cote - dh) / 2), dl, dh);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", QUALITE));
    if (!blob || (blob.size >= f.size && estCarre(l, h) && Math.max(l, h) <= COTE_MAX)) return f;
    return new File([blob], f.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return f;
  }
}

/** Envoie les photos (une ou plusieurs), chacune préparée par preparerPhoto. Ne lève jamais : un échec d'envoi est rendu dans `erreur`. */
/** Photo non carrée : `rogner` (components/ui/Rogneur.tsx) propose le cadrage avant l'envoi. */
export async function envoyerImagesCarrees(fichiers: File[], rogner?: (f: File) => Promise<File | "entiere" | null>): Promise<{ urls: string[]; refusees: string[]; erreur?: string }> {
  const urls: string[] = [];
  let erreur: string | undefined;
  // Tous les cadrages d'abord, puis les envois : le marchand n'attend pas entre deux photos.
  const choisies: File[] = [];
  for (const f of fichiers) {
    if (!rogner || f.type === "image/gif") { choisies.push(f); continue; }
    const d = await dimensions(f).catch(() => null);
    const choix = d && !estCarre(d.l, d.h) ? await rogner(f) : "entiere";
    if (choix) choisies.push(choix === "entiere" ? f : choix);
  }
  for (const brut of choisies) {
    const f = await preparerPhoto(brut);
    const fd = new FormData();
    fd.append("file", f);
    // Envoi direct navigateur → stockage, comme le logo et les vidéos : passer par /api/upload
    // (écriture depuis le serveur Cloudflare) restait bloqué indéfiniment en prod.
    const res = await televerser(fd, "image").catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { erreur = data.error === "blob_not_configured" ? "Stockage des fichiers non configuré" : data.error || "Erreur upload"; continue; }
    urls.push(data.url);
  }
  return { urls, refusees: [], erreur };
}

export const MESSAGE_REFUS = (refusees: string[]) => `Image${refusees.length > 1 ? "s" : ""} non envoyée${refusees.length > 1 ? "s" : ""} : ${refusees.join(", ")}`;
