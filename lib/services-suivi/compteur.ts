// Compte chaque appel aux services externes (par jour) et alerte aussitôt quand un quota est épuisé.
// Ne lève jamais d'erreur : le suivi ne doit pas casser la fonction suivie.
import { prisma } from "@/lib/prisma";
import { SERVICE, estQuota, jourUtc } from "./regles";

export async function noterAppel(service: string, r: { ok: boolean; quota?: boolean; dureeMs?: number; unites?: number }) {
  try {
    const jour = jourUtc(), n = { appels: 1, echecs: r.ok ? 0 : 1, quotas: r.quota ? 1 : 0, dureeMs: Math.min(600_000, Math.round(r.dureeMs ?? 0)), unites: r.unites ?? 0 };
    await prisma.compteurService.upsert({
      where: { service_jour: { service, jour } }, create: { service, jour, ...n },
      update: { appels: { increment: 1 }, echecs: { increment: n.echecs }, quotas: { increment: n.quotas }, dureeMs: { increment: n.dureeMs }, unites: { increment: n.unites } },
    });
    // De nouveau servi après un refus : plus « épuisé » (sans effacer le palier, pour ne pas alerter en boucle).
    if (r.ok) await prisma.etatService.updateMany({ where: { service, epuiseAt: { lt: new Date(Date.now() - 60_000) } }, data: { epuiseAt: null } });
    if (r.quota) {
      const { signalerEpuise } = await import("./alertes");
      await signalerEpuise(service);
    }
  } catch (e) { console.warn("[services]", service, e instanceof Error ? e.message.slice(0, 120) : e); }
}

/** Mesure un appel : durée, échec, quota (d'après le statut ou le message d'erreur). */
export async function suivre<T>(service: string, appel: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    const v = await appel();
    await noterAppel(service, { ok: true, dureeMs: Date.now() - t0 });
    return v;
  } catch (e: any) {
    const message = String(e?.message ?? e), statut = Number(e?.status ?? e?.code ?? message.match(/\b([45]\d\d)\b/)?.[1]) || null;
    await noterAppel(service, { ok: false, quota: estQuota(statut, message), dureeMs: Date.now() - t0 });
    throw e;
  }
}

/** Comme suivre(), pour un fetch dont le statut HTTP dit tout. */
export async function suivreFetch(service: string, appel: () => Promise<Response>): Promise<Response> {
  const t0 = Date.now();
  try {
    const r = await appel();
    await noterAppel(service, { ok: r.ok, quota: r.status === 429 || r.status === 402, dureeMs: Date.now() - t0 });
    return r;
  } catch (e) { await noterAppel(service, { ok: false, dureeMs: Date.now() - t0 }); throw e; }
}

export const configure = (service: string) => {
  const s = SERVICE[service];
  if (!s) return false;
  if (service === "nvidia") return !!(process.env.NVIDIA_API_KEY || process.env.NVIDIA_KEY_DEEPSEEK);
  return s.variables.every((v) => !!process.env[v]?.trim());
};
