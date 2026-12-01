// Command Center — Services & quotas : tout ce qui fait tourner AXSO (IA, base, hébergement, messages,
// paiements) : consommation, refus de quota, abonnements. Super-admin ; aucune clé n'est affichée.
import { redirect } from "next/navigation";
import { getAdminSessionPour } from "@/lib/admin-auth";
import { getT } from "@/lib/i18n/serveur";
import { vueServices } from "@/lib/services-suivi/vue";
import { EnTetePage, Carte, GrilleKpi, Note } from "@/components/command-center/ui";
import { FicheService } from "./FicheService";

export const dynamic = "force-dynamic";

export default async function PageServices() {
  const s = await getAdminSessionPour("integrations");
  if (!s || s.role !== "admin") redirect("/admin?refus=1");
  const t = await getT();
  const l = await vueServices();
  const nb = (f: string) => l.filter((x) => x.feu === f).length;
  const total = l.reduce((n, x) => n + (x.prixXaf ?? 0), 0), prochaine = l.filter((x) => x.echeance).sort((a, b) => a.echeance!.getTime() - b.echeance!.getTime())[0];
  const chiffres: [string, string, string][] = [
    [t("En panne ou épuisés"), String(nb("rouge")), t("À traiter maintenant")],
    [t("À surveiller"), String(nb("orange")), t("Plus de 70 %, échecs ou échéance proche")],
    [t("En ordre"), String(nb("vert")), t("Services configurés")],
    [t("Abonnements par mois"), `${Math.round(total).toLocaleString("fr-FR")} FCFA`, t("Montants saisis ci-dessous")],
    [t("Prochaine échéance"), prochaine ? prochaine.echeance!.toISOString().slice(0, 10) : "—", prochaine ? prochaine.nom : t("Aucune date saisie")],
  ];
  return (
    <div className="space-y-5">
      <EnTetePage eyebrow={t("Plateforme")} titre={t("Services & quotas")} sousTitre={t("Ce qui fait tourner AXSO : consommation, refus, abonnements et alertes.")} />
      <GrilleKpi colonnes={6}>{chiffres.map(([nom, v, sous]) => <div key={nom} className="cc-card p-3.5 min-w-0"><p className="text-[12px] font-medium cc-muted truncate">{nom}</p><p className="font-semibold cc-num mt-1 text-[21px] truncate">{v}</p><p className="cc-faint text-[11px] mt-1.5 truncate">{sous}</p></div>)}</GrilleKpi>
      <Note>{t("Gemini et NVIDIA ne donnent pas leur quota restant : AXSO compte ses propres appels et détecte les refus. Aucune valeur n'est inventée.")}</Note>
      {[...new Set(l.map((x) => x.famille))].map((f) => (
        <Carte key={f} titre={t(f)}>
          <div className="grid gap-3 lg:grid-cols-2">{l.filter((x) => x.famille === f).map((x) => <FicheService key={x.id} s={{ ...x, releveAt: x.releveAt?.toISOString() ?? null, epuiseAt: x.epuiseAt?.toISOString() ?? null, echeance: x.echeance?.toISOString() ?? null }} />)}</div>
        </Carte>
      ))}
    </div>
  );
}
