// Images générées par Cloudflare Workers AI (offre gratuite : 10 000 unités par jour UTC, refus
// au-delà, jamais de facturation sur l'offre Free). Un seul point d'appel pour toute la plateforme.
// Principal : FLUX.2 Klein (bannières larges) ; secours : FLUX.1 Schnell (carré 1024, que le design
// recadre avec object-fit). Chaque appel est enregistré dans DepenseIa : `entree` = unités consommées.
import { prisma } from "@/lib/prisma";
import { enregistrerDepense } from "./depenses";
import { noterAppel } from "@/lib/services-suivi/compteur";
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

async function appeler(modele: "flux-2-klein-4b" | "flux-1-schnell", prompt: string, largeur: number, hauteur: number) {
  const entetes: Record<string, string> = { Authorization: `Bearer ${process.env.CLOUDFLARE_AI_TOKEN}` };
  let corps: BodyInit;
  if (modele === "flux-2-klein-4b") {
    const f = new FormData();
    f.set("prompt", prompt); f.set("width", String(largeur)); f.set("height", String(hauteur));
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

/** Lève QuotaImages (à reprendre plus tard) ou une erreur de moteur. */
export async function genererImageCloudflare(o: { prompt: string; largeur?: number; hauteur?: number; tenantId?: string }): Promise<{ donnees: Buffer; mime: string }> {
  if (!cloudflareConfigure()) throw new Error("Moteur d'images non configuré (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN)");
  // ponytail: lecture puis appel, sans réservation — quelques images simultanées peuvent dépasser le
  // plafond ; la marge de 500 unités sous les 10 000 gratuites les absorbe.
  const [jour, boutique] = await Promise.all([usageImagesDuJour(), o.tenantId ? usageImagesDuJour(o.tenantId) : null]);
  if (jour.unites + UNITES["flux-2-klein-4b"] > PLAFOND_UNITES) throw new QuotaImages("Quota gratuit d'images atteint pour aujourd'hui");
  if (boutique && boutique.images >= IMAGES_MAX_PAR_BOUTIQUE) throw new QuotaImages("Limite d'images de la boutique atteinte pour aujourd'hui");

  const { largeur, hauteur } = dimensions(o.largeur, o.hauteur);
  const noter = (modele: string, unites: number, ok: boolean) =>
    enregistrerDepense({ tenantId: o.tenantId, action: "image", fournisseur: "cloudflare", modele, entree: unites, images: ok ? 1 : 0, coutUsd: 0, statut: ok ? "ok" : "echec" }).catch(() => {});
  let derniere: unknown;
  for (const modele of ["flux-2-klein-4b", "flux-1-schnell"] as const) {
    try {
      const { unites, ...image } = await appeler(modele, o.prompt, largeur, hauteur);
      await noter(modele, unites, true);
      await noterAppel("cloudflare_images", { ok: true, unites });
      return image;
    } catch (e) {
      if (e instanceof QuotaImages) throw e;
      derniere = e;
      await noterAppel("cloudflare_images", { ok: false });
      // Délai dépassé : Cloudflare a pu facturer l'image, on compte ses unités par prudence.
      await noter(modele, (e as any)?.name === "TimeoutError" ? UNITES[modele] : 0, false);
      console.warn("[images]", modele, e instanceof Error ? e.message : e);
    }
  }
  throw derniere;
}
