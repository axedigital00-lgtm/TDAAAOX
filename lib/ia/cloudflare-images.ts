// Images générées par Cloudflare Workers AI (offre gratuite : 10 000 unités par jour UTC, refus
// au-delà, jamais de facturation sur l'offre Free). Un seul point d'appel pour toute la plateforme.
// Principal : FLUX.2 Klein (bannières larges) ; secours : FLUX.1 Schnell (carré 1024, que le design
// recadre avec object-fit). Quota épuisé ou panne : relais Pollinations, puis Gemini image (quotas à part).
// Tous épuisés : QuotaImages, la demande attend la recharge (lib/visuels-ia/service.ts). Chaque appel est enregistré dans DepenseIa : `entree` = unités consommées.
import { prisma } from "@/lib/prisma";
import { enregistrerDepense } from "./depenses";
import { noterAppel, suivre, suivreFetch } from "@/lib/services-suivi/compteur";
import { generateImageGemini, hasGemini } from "@/lib/llm-client";
import { IMAGES_MAX_PAR_BOUTIQUE, PLAFOND_UNITES, UNITES, dimensions } from "./cloudflare-regles";

export class QuotaImages extends Error {}

export const cloudflareConfigure = () => !!(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_AI_TOKEN);

const debutJourUtc = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

export async function usageImagesDuJour(tenantId?: string) {
  const u = await prisma.depenseIa.aggregate({
    where: { fournisseur: "cloudflare", createdAt: { gte: debutJourUtc() }, ...(tenantId && { tenantId }) },
    _sum: { entree: true, images: true },
  });
  return { unites: u._sum.entree ?? 0, images: u._sum.images ?? 0 };
}

async function appeler(modele: "flux-2-klein-4b" | "flux-1-schnell", prompt: string, largeur: number, hauteur: number, reference?: Reference) {
  const entetes: Record<string, string> = { Authorization: `Bearer ${process.env.CLOUDFLARE_AI_TOKEN}` };
  let corps: BodyInit;
  if (modele === "flux-2-klein-4b") {
    const f = new FormData();
    f.set("prompt", prompt); f.set("width", String(largeur)); f.set("height", String(hauteur));
    if (reference) f.set("input_image_0", new Blob([new Uint8Array(reference.donnees)], { type: reference.mime }));
    corps = f;
  } else {
    entetes["Content-Type"] = "application/json";
    corps = JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 });
  }
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/${modele}`, {
    method: "POST", headers: entetes, body: corps, signal: AbortSignal.timeout(60_000),
  });
  const d: any = await r.json().catch(() => ({}));
  const code = d?.errors?.[0]?.code;
  if (r.status === 429 || code === 4006) { await noterAppel("cloudflare_images", { ok: false, quota: code === 4006 }); throw new QuotaImages("Quota gratuit d'images atteint pour aujourd'hui"); }
  const b64 = d?.result?.image;
  if (!r.ok || typeof b64 !== "string") throw new Error(`Cloudflare ${modele} ${r.status} ${code ?? ""}`.trim());
  const donnees = Buffer.from(b64, "base64");
  return { donnees, mime: donnees[0] === 0x89 ? "image/png" : donnees[0] === 0x52 ? "image/webp" : "image/jpeg", unites: Math.ceil(Number(r.headers.get("cf-ai-neurons")) || UNITES[modele]) };
}

// Relais : chacun mis de côté 1 h après un refus de quota, pour ne pas le réessayer à chaque image.
const enPause: Record<string, number> = {};
const RELAIS: { id: string; actif: () => boolean; generer: (prompt: string, l: number, h: number) => Promise<{ donnees: Buffer; mime: string }> }[] = [
  { id: "pollinations", actif: () => true, generer: async (prompt, l, h) => {
    // Gratuit sans clé (débit limité) ; POLLINATIONS_TOKEN, gratuit aussi, donne plus de débit.
    const jeton = process.env.POLLINATIONS_TOKEN?.trim();
    const r = await suivreFetch("pollinations", () => fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 1500))}?width=${l}&height=${h}&model=flux&nologo=true&private=true&seed=${Math.floor(Math.random() * 1e6)}`,
      { headers: jeton ? { Authorization: `Bearer ${jeton}` } : {}, signal: AbortSignal.timeout(90_000) }));
    if (r.status === 429 || r.status === 402) throw new QuotaImages("pollinations");
    const mime = r.headers.get("content-type") ?? "";
    if (!r.ok || !mime.startsWith("image/")) throw new Error(`Pollinations ${r.status}`);
    return { donnees: Buffer.from(await r.arrayBuffer()), mime };
  } },
  { id: "gemini_images", actif: hasGemini, generer: async (prompt) => {
    const url = await suivre("gemini_images", () => generateImageGemini(prompt)).catch((e) => { throw /429|quota|RESOURCE_EXHAUSTED/i.test(String(e?.message ?? e)) ? new QuotaImages("gemini") : e; });
    const [meta, b64] = url?.split(",") ?? [];
    if (!b64) throw new Error("Gemini : aucune image");
    return { donnees: Buffer.from(b64, "base64"), mime: meta.match(/data:(.*?);/)?.[1] ?? "image/png" };
  } },
];

async function parRelais(o: { prompt: string; tenantId?: string }, largeur: number, hauteur: number) {
  for (const r of RELAIS) {
    if (!r.actif() || (enPause[r.id] ?? 0) > Date.now()) continue;
    try {
      const image = await r.generer(o.prompt, largeur, hauteur);
      await enregistrerDepense({ tenantId: o.tenantId, action: "image", fournisseur: r.id, modele: r.id, entree: 0, images: 1, coutUsd: 0, statut: "ok" }).catch(() => {});
      return image;
    } catch (e) {
      if (e instanceof QuotaImages) enPause[r.id] = Date.now() + 3_600_000;
      console.warn("[images] relais", r.id, e instanceof Error ? e.message : e);
    }
  }
  throw new QuotaImages("Quota gratuit d'images atteint pour aujourd'hui");
}

/** Lève QuotaImages (à reprendre plus tard) ou une erreur de moteur. */
/** Photo du produit envoyée par le marchand : FLUX.2 klein s'en sert de modèle (input_image_0). */
export interface Reference { donnees: Buffer; mime: string }

export async function genererImageCloudflare(o: { prompt: string; largeur?: number; hauteur?: number; tenantId?: string; reference?: Reference }): Promise<{ donnees: Buffer; mime: string }> {
  // ponytail: lecture puis appel, sans réservation — quelques images simultanées peuvent dépasser le
  // plafond ; la marge de 500 unités sous les 10 000 gratuites les absorbe.
  const [jour, boutique] = await Promise.all([usageImagesDuJour(), o.tenantId ? usageImagesDuJour(o.tenantId) : null]);
  if (boutique && boutique.images >= IMAGES_MAX_PAR_BOUTIQUE) throw new QuotaImages("Limite d'images de la boutique atteinte pour aujourd'hui");
  const { largeur, hauteur } = dimensions(o.largeur, o.hauteur);
  if (!cloudflareConfigure() || jour.unites + UNITES["flux-2-klein-4b"] > PLAFOND_UNITES) return parRelais(o, largeur, hauteur);

  const noter = (modele: string, unites: number, ok: boolean) =>
    enregistrerDepense({ tenantId: o.tenantId, action: "image", fournisseur: "cloudflare", modele, entree: unites, images: ok ? 1 : 0, coutUsd: 0, statut: ok ? "ok" : "echec" }).catch(() => {});
  let derniere: unknown;
  // Avec une photo de référence : klein avec la photo, puis klein sans elle si elle est refusée, puis schnell.
  const essais = [...(o.reference ? [["flux-2-klein-4b", o.reference] as const] : []), ["flux-2-klein-4b", undefined] as const, ["flux-1-schnell", undefined] as const];
  for (const [modele, reference] of essais) {
    try {
      const { unites, ...image } = await appeler(modele, reference ? `${o.prompt}\n\nThe reference image shows the merchant's real product: keep exactly this product (shape, packaging, colours, label), shown from a different angle and staging that suits this scene. Do not copy the reference photo.` : o.prompt, largeur, hauteur, reference);
      await noter(modele, unites, true);
      await noterAppel("cloudflare_images", { ok: true, unites });
      return image;
    } catch (e) {
      if (e instanceof QuotaImages) return parRelais(o, largeur, hauteur);
      derniere = e;
      await noterAppel("cloudflare_images", { ok: false });
      // Délai dépassé : Cloudflare a pu facturer l'image, on compte ses unités par prudence.
      await noter(modele, (e as any)?.name === "TimeoutError" ? UNITES[modele] : 0, false);
      console.warn("[images]", modele, e instanceof Error ? e.message : e);
    }
  }
  console.warn("[images] Cloudflare en panne, relais :", derniere instanceof Error ? derniere.message : derniere);
  return parRelais(o, largeur, hauteur);
}
