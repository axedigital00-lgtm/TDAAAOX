// Relevés chez les fournisseurs (Neon, Cloudflare, domaine), au plus une fois par heure, puis paliers et
// échéances. Lecture seule. Une valeur inconnue n'est jamais inventée.
import { prisma } from "@/lib/prisma";
import { usageImagesDuJour } from "@/lib/ia/cloudflare-images";
import { configure } from "./compteur";
import { prevenirEcheance, prevenirEpuisement, traiterPalier } from "./alertes";
import { SERVICE, SERVICES, bornesPeriode, epuisementEstime, jourUtc, palier, periodeDe, rappelAvant, type Service } from "./regles";

type Releve = { consomme: number | null; lignes: { nom: string; valeur: string }[]; echeance?: Date | null };
const HEURE = 3_600_000;
const lire = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`réponse ${r.status}`);
  return r.json() as Promise<any>;
};
const go = (o: unknown) => (Number.isFinite(Number(o)) ? `${(Number(o) / 1e9).toFixed(2)} Go` : null);
const lignes = (l: [string, string | null | undefined][]) => l.filter((x): x is [string, string] => !!x[1]).map(([nom, valeur]) => ({ nom, valeur }));

const RELEVES: Record<string, () => Promise<Releve>> = {
  neon: async () => {
    const { project: p } = await lire(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(process.env.NEON_PROJECT_ID!)}`, { headers: { Authorization: `Bearer ${process.env.NEON_API_KEY}`, Accept: "application/json" } });
    const cu = Number.isFinite(Number(p?.compute_time_seconds)) && p?.compute_time_seconds != null ? Number(p.compute_time_seconds) / 3600 : null;
    return { consomme: cu, lignes: lignes([["Calcul", cu === null ? null : `${cu.toFixed(1)} CU-h`], ["Stockage", go(p?.synthetic_storage_size)], ["Trafic sortant", go(p?.data_transfer_bytes)], ["Recharge", p?.consumption_period_end?.slice?.(0, 10)]]) };
  },
  cloudflare_workers: async () => {
    const d = await lire("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query($c:String!,$d:Date!){viewer{accounts(filter:{accountTag:$c}){workersInvocationsAdaptive(limit:100,filter:{date_geq:$d}){sum{requests errors subrequests}}}}}", variables: { c: process.env.CLOUDFLARE_ACCOUNT_ID, d: jourUtc() } }),
    });
    if (d?.errors?.length) throw new Error(String(d.errors[0].message).slice(0, 120));
    const l: any[] = d?.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
    const somme = (k: string) => l.reduce((n, x) => n + (Number(x?.sum?.[k]) || 0), 0);
    return { consomme: somme("requests"), lignes: lignes([["Requêtes du jour", somme("requests").toLocaleString("fr-FR")], ["Erreurs", somme("errors").toLocaleString("fr-FR")], ["Sous-requêtes", somme("subrequests").toLocaleString("fr-FR")]]) };
  },
  cloudflare_images: async () => {
    const u = await usageImagesDuJour();
    return { consomme: u.unites, lignes: lignes([["Unités du jour", String(u.unites)], ["Images du jour", String(u.images)]]) };
  },
  domaine: async () => {
    const d = await lire("https://rdap.org/domain/axsoafrica.com", { headers: { Accept: "application/rdap+json" } });
    const fin = (d?.events ?? []).find((e: any) => e?.eventAction === "expiration")?.eventDate;
    return { consomme: null, lignes: lignes([["Expiration", fin?.slice?.(0, 10)]]), echeance: fin ? new Date(fin) : null };
  },
  taux: async () => {
    const d = await lire("https://open.er-api.com/v6/latest/XAF");
    if (d?.result !== "success") throw new Error("source indisponible");
    return { consomme: null, lignes: lignes([["Dernière mise à jour", d.time_last_update_utc?.slice?.(0, 16)]]) };
  },
};
const CONFIGURE = (id: string) => id === "domaine" || id === "taux" || id === "cloudflare_images" || configure(id);
export const aReleve = (id: string) => id in RELEVES;

export async function releverService(id: string, force = false) {
  if (!RELEVES[id] || !CONFIGURE(id)) return;
  await prisma.etatService.upsert({ where: { service: id }, create: { service: id }, update: {} });
  // Un seul relevé par heure, même si deux tâches se croisent.
  const { count } = await prisma.etatService.updateMany({ where: { service: id, ...(force ? {} : { OR: [{ tentativeAt: null }, { tentativeAt: { lt: new Date(Date.now() - HEURE) } }] }) }, data: { tentativeAt: new Date() } });
  if (!count) return;
  try {
    const r = await RELEVES[id]();
    const e = await prisma.etatService.update({ where: { service: id }, data: { releve: { consomme: r.consomme, lignes: r.lignes }, releveAt: new Date(), erreur: null, ...(r.echeance && { echeance: r.echeance }) } });
    await traiterPalier(id, palier(r.consomme, e.plafond ?? SERVICE[id].plafond ?? null));
  } catch (err) {
    await prisma.etatService.update({ where: { service: id }, data: { erreur: (err instanceof Error ? err.message : "erreur").slice(0, 160) } });
  }
}

/** Rappels 7 jours, 3 jours et 1 heure avant l'épuisement estimé. Suivi dans une ligne à part (« <service>:quota »). */
async function rappelerQuota(s: Service, consomme: number | null, plafond: number | null) {
  const cible = epuisementEstime({ consomme, plafond, ...bornesPeriode(s) });
  if (!cible || (consomme ?? 0) >= (plafond ?? 0)) return; // déjà épuisé : l'alerte « épuisé » suffit
  const service = `${s.id}:quota`, periode = periodeDe(s);
  const e = await prisma.etatService.upsert({ where: { service }, create: { service, periode }, update: {} });
  const r = rappelAvant(cible, e.periode === periode ? e.rappelJours : null);
  if (!r) return; // 0 : idem, l'alerte « épuisé » suffit
  const { count } = await prisma.etatService.updateMany({ where: { service, periode: e.periode, rappelJours: e.rappelJours }, data: { periode, rappelJours: r } });
  if (count) await prevenirEpuisement(s.id, r);
}

/** Tâche planifiée : relevés dus, paliers des services comptés par AXSO, échéances. */
export async function passeServices() {
  for (const s of SERVICES) if (aReleve(s.id)) await releverService(s.id).catch(() => {});
  const etats = await prisma.etatService.findMany();
  const jour = jourUtc(), mois = jour.slice(0, 7);
  const jours = await prisma.compteurService.findMany({ where: { jour: { gte: `${mois}-01` } } });
  for (const e of etats) {
    const s = SERVICE[e.service];
    if (!s) continue;
    const l = jours.filter((c) => c.service === s.id && (s.periode === "mois" || c.jour === jour));
    const plafond = e.plafond ?? s.plafond ?? null;
    if (!aReleve(s.id)) {
      // Épuisé aujourd'hui : on reste à 100 jusqu'à la recharge, même sans plafond connu.
      const epuise = l.some((c) => c.quotas > 0) && e.niveau === 100;
      if (!epuise) await traiterPalier(s.id, palier(l.reduce((n, c) => n + c.appels, 0), plafond)).catch(() => {});
    }
    const releve = e.releve as { consomme?: number | null } | null;
    await rappelerQuota(s, aReleve(s.id) ? releve?.consomme ?? null : l.reduce((n, c) => n + c.appels, 0), plafond).catch(() => {});
    const r = rappelAvant(e.echeance, e.rappelJours);
    if (r !== null) {
      const { count } = await prisma.etatService.updateMany({ where: { service: e.service, rappelJours: e.rappelJours }, data: { rappelJours: r } });
      if (count) await prevenirEcheance(s.nom, r);
    }
  }
  return { services: etats.length };
}
