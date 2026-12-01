// Données de la page « Services & quotas » (lecture).
import { prisma } from "@/lib/prisma";
import { configure } from "./compteur";
import { aReleve } from "./releves";
import { SERVICES, enXaf, feu, jourUtc, palier } from "./regles";

const TAUX_USD = 600;

export async function vueServices(maintenant = new Date()) {
  const jour = jourUtc(maintenant), mois = jour.slice(0, 7), depuis = jourUtc(new Date(maintenant.getTime() - 29 * 86_400_000));
  const [etats, compteurs] = await Promise.all([prisma.etatService.findMany(), prisma.compteurService.findMany({ where: { jour: { gte: depuis < `${mois}-01` ? depuis : `${mois}-01` } }, orderBy: { jour: "asc" } })]);
  return SERVICES.map((s) => {
    const e = etats.find((x) => x.service === s.id) ?? null, c = compteurs.filter((x) => x.service === s.id);
    const periode = c.filter((x) => (s.periode === "jour" ? x.jour === jour : x.jour.startsWith(mois)));
    const somme = (k: "appels" | "echecs" | "quotas" | "dureeMs") => periode.reduce((n, x) => n + x[k], 0);
    const releve = (e?.releve ?? null) as { consomme: number | null; lignes: { nom: string; valeur: string }[] } | null;
    const plafond = e?.plafond ?? s.plafond ?? null, appels = somme("appels"), echecs = somme("echecs");
    const consomme = aReleve(s.id) ? releve?.consomme ?? null : appels;
    const ok = s.variables.length === 0 || configure(s.id) || (s.id === "cloudflare_images" && !!process.env.CLOUDFLARE_AI_TOKEN);
    const echeanceJours = e?.echeance ? Math.ceil((e.echeance.getTime() - maintenant.getTime()) / 86_400_000) : null;
    return {
      ...s, configure: ok, plafond, consomme, niveau: palier(consomme, plafond), appels, echecs, quotas: somme("quotas"), dureeMoyenne: appels ? Math.round(somme("dureeMs") / appels) : null,
      lignes: releve?.lignes ?? [], releveAt: e?.releveAt ?? null, erreur: e?.erreur ?? null, epuiseAt: e?.epuiseAt ?? null, releveAuto: aReleve(s.id),
      offre: e?.offre ?? null, prix: e?.prix ?? null, devise: e?.devise ?? "USD", echeance: e?.echeance ?? null, echeanceJours, prixXaf: enXaf(e?.prix ?? null, e?.devise ?? "USD", TAUX_USD),
      historique: c.filter((x) => x.jour >= depuis).map((x) => ({ jour: x.jour, appels: x.appels, echecs: x.echecs })),
      feu: feu({ configure: ok, niveau: palier(consomme, plafond), epuise: !!e?.epuiseAt && jourUtc(e.epuiseAt) === jour, appels, echecs, erreur: e?.erreur ?? null, echeanceJours }),
    };
  });
}
export type LigneService = Awaited<ReturnType<typeof vueServices>>[number];
