// Alertes des services : notification push aux admins et e-mail, une seule fois par palier et par période.
import { prisma } from "@/lib/prisma";
import { pousserAdmins } from "@/lib/push";
import { envoyerAlerteService } from "@/lib/email";
import { SERVICE, decisionAlerte, libelleRappel, periodeDe, type Palier } from "./regles";

async function prevenir(titre: string, message: string) {
  await Promise.allSettled([
    pousserAdmins({ titre, message, lien: "/admin/services", type: "service_quota" }),
    envoyerAlerteService({ titre, message }),
  ]);
}

/** Enregistre le palier atteint et prévient s'il le faut. La mise à jour conditionnelle évite les doublons. */
export async function traiterPalier(service: string, niveau: Palier, detail = "") {
  const s = SERVICE[service];
  if (!s) return;
  const periode = periodeDe(s);
  const avant = await prisma.etatService.upsert({ where: { service }, create: { service }, update: {} });
  const d = decisionAlerte(avant, niveau, periode);
  if (niveau === 100 && !avant.epuiseAt) await prisma.etatService.update({ where: { service }, data: { epuiseAt: new Date() } });
  if (!d && avant.periode === periode) return;
  const { count } = await prisma.etatService.updateMany({
    where: { service, niveau: avant.niveau, periode: avant.periode },
    data: { niveau, periode, epuiseAt: niveau === 100 ? new Date() : avant.periode === periode ? avant.epuiseAt : null },
  });
  if (!count || !d) return;
  if (d === "retour") return prevenir(`✅ ${s.nom} : retour à la normale`, "Le quota est rechargé.");
  await prevenir(
    niveau === 100 ? `🔴 ${s.nom} : quota épuisé` : `🟠 ${s.nom} : ${niveau} % du quota utilisé`,
    `${s.role}.${detail ? ` ${detail}.` : ""}${niveau === 100 ? (s.secours ? ` Secours actif : ${s.secours}.` : " Aucun secours pour ce service.") : ""}`,
  );
}

/** Le fournisseur a répondu « quota dépassé » ou « paiement requis ». */
export const signalerEpuise = (service: string) => traiterPalier(service, 100, "Le service refuse de nouveaux appels");
export const prevenirEcheance = (nom: string, heures: number) =>
  prevenir(`${heures <= 1 ? "🔴" : "🟠"} ${nom} : échéance ${libelleRappel(heures)}`, "Vérifie le paiement ou renouvelle la clé pour éviter une coupure.");
export const prevenirEpuisement = (id: string, heures: number) =>
  prevenir(`${heures <= 1 ? "🔴" : "🟠"} ${SERVICE[id].nom} : quota épuisé ${libelleRappel(heures)} au rythme actuel`, `${SERVICE[id].role}.${SERVICE[id].secours ? ` Secours : ${SERVICE[id].secours}.` : " Aucun secours pour ce service."}`);
