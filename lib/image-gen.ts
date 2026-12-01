// Génération d'images — Cloudflare Workers AI (lib/ia/cloudflare-images.ts), seul moteur d'images
// d'Axso. Quota gratuit atteint ou moteur en panne : generateProductImage() rend null, pour ne
// jamais bloquer la création d'un produit ou d'une boutique.

import { put } from "@vercel/blob";
import { ecrireLocal, localPossible } from "./visuels-ia/local";
import { genererImageCloudflare } from "./ia/cloudflare-images";
import { dossierBoutique } from "./fichiers-boutique";

export interface ImageGenOptions {
  prompt: string;
  largeur?: number;
  hauteur?: number;
  tenantId?: string; // rangement dans les Fichiers de la boutique
}

/** Upload une image générée (data: URL) vers Vercel Blob si configuré, sinon la garde en data: URL. */
export async function persisterImageGeneree(dataUrl: string, tenantId?: string) { return persistGeneratedImage(dataUrl, tenantId); }

async function persistGeneratedImage(dataUrl: string, tenantId?: string): Promise<string> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    if (!localPossible()) return dataUrl;
    const [meta, b64] = dataUrl.split(",");
    return ecrireLocal(Buffer.from(b64, "base64"), meta.match(/image\/(\w+)/)?.[1] ?? "png").catch(() => dataUrl);
  }
  try {
    const [meta, base64] = dataUrl.split(",");
    const mimeType = meta.match(/data:(.*?);base64/)?.[1] ?? "image/png";
    const ext = mimeType.split("/")[1]?.split("+")[0] ?? "png";
    const buffer = Buffer.from(base64, "base64");
    const dossier = tenantId ? `${dossierBoutique(tenantId)}images/` : "ia-generation/";
    const blob = await put(`${dossier}ia-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`, buffer, {
      access: "public",
      contentType: mimeType,
    });
    return blob.url;
  } catch (err) {
    console.error("[image-gen/blob]", err);
    return dataUrl;
  }
}

/** Génère une image (Cloudflare Workers AI). Retourne null (jamais d'exception) si le quota ou le réseau échoue. */
export async function generateProductImage(opts: ImageGenOptions): Promise<string | null> {
  try {
    const { donnees, mime } = await genererImageCloudflare(opts);
    return await persistGeneratedImage(`data:${mime};base64,${donnees.toString("base64")}`, opts.tenantId);
  } catch (err) {
    console.error("[image-gen]", (err as any)?.message ?? err);
    return null;
  }
}

/** Version historique attendue par les appelants existants — retourne "" plutôt que null en cas d'échec (pas d'image cassée dans l'UI). */
export async function generateProductImageUrl(prompt: string, tenantId?: string): Promise<string> {
  const url = await generateProductImage({ prompt, tenantId });
  return url ?? "";
}

// Construit le prompt d'image d'un produit
export function buildProductImagePrompt(nom: string, categorie: string, style = "product_white"): string {
  const styleMap: Record<string, string> = {
    product_white: "professional product photography, pure white background, studio lighting, e-commerce, sharp details, 8K quality",
    product_lifestyle: "lifestyle product photography, African context, natural lighting, warm atmosphere, premium quality",
    social_media: "Instagram post visual, vibrant colors, African aesthetic, eye-catching, high quality",
    banner: "wide marketing banner, professional design, African colors, premium brand look",
  };
  return `${nom}, ${categorie}, ${styleMap[style] ?? styleMap.product_white}`;
}
