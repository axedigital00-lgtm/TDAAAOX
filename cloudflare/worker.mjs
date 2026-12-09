import handler from "vinext/server/fetch-handler";
import { contexteWorker } from "../lib/contexte-worker";
import schedules from "../vercel.json";

// Tâches de /api/cron/automatisations selon le passage. Toutes les 5 minutes : ce qui doit
// tenir l'heure annoncée (lancements, paiements…) ; le reste une fois par jour.
const TACHES_AUTOMATISATIONS = {
  "*/5 * * * *": ["lancements", "logistique", "paiements", "versements", "achatsCoins", "abandonsReleasit", "visuels", "sheets", "services"],
  "0 7 * * *": ["automatisations", "relances", "livraisons", "imports", "rappelsLive", "studio", "sousDomaines", "rappelsEssai", "rappelsAbonnement", "rappelsSeances", "adhesions", "rappelsDomaines"],
};

export default {
  fetch(request, env, ctx) {
    return contexteWorker.run({}, () => handler.fetch(request, env, ctx));
  },
  async scheduled(event, env) {
    if (env.AXSO_CRONS_ENABLED !== "1") return;
    // Toutes les routes inscrites dans vercel.json pour ce passage (plusieurs routes peuvent partager un horaire).
    const jobs = schedules.crons.filter(job => job.schedule === event.cron);
    if (!jobs.length || !env.CRON_SECRET) throw new Error("Configuration cron AXSO incomplète");
    const appels = jobs.flatMap(job => job.path === "/api/cron/automatisations"
      ? TACHES_AUTOMATISATIONS[event.cron].map(tache => ({ path: job.path, tache }))
      : [{ path: job.path, tache: null }]);
    const echecs = [];
    for (const { path, tache } of appels) {
      const url = new URL(path, env.AUTH_URL);
      if (tache) url.searchParams.set("tache", tache);
      try {
        const response = await env.SELF.fetch(url, { redirect: "manual", headers: { Authorization: `Bearer ${env.CRON_SECRET}` } });
        await response.body?.cancel();
        if (!response.ok) echecs.push(tache ?? path);
      } catch { echecs.push(tache ?? path); }
    }
    if (echecs.length) throw new Error(`Échec des tâches AXSO : ${echecs.join(", ")}`);
  },
};
