import type { Metadata } from "next";
import Link from "next/link";
import { ProlongerSession } from "@/components/ProlongerSession";
import { ActivationPush } from "@/components/ActivationPush";
import { I18nProvider } from "@/components/I18nProvider";
import { EspaceAgenceShell } from "@/components/agence/EspaceAgenceShell";
import { dico, getLangue, getT } from "@/lib/i18n/serveur";
import { agenceConnectee } from "./session";

export const metadata: Metadata = { title: "Espace agence · AXSO", robots: { index: false, follow: false } };

// Espace des agences de livraison : courses confiées par les boutiques, livreurs, carte, gains.
export default async function AgenceLayout({ children }: { children: React.ReactNode }) {
  const { agence } = await agenceConnectee();
  const t = await getT();
  return (
    <I18nProvider langue={await getLangue()} dico={await dico("dashboard")}>
      <EspaceAgenceShell nom={agence.nom}>
        <ActivationPush espace="agence" />
        <ProlongerSession />
        {agence.suspendu ? (
          <div className="axd-banner axd-banner--critical" role="alert" style={{ marginBottom: 16 }}><div className="axd-banner__body"><b>{t("Agence suspendue")}</b>{agence.motifSuspension ? ` : ${agence.motifSuspension}` : ""}. {t("Les boutiques ne peuvent plus vous confier de courses. Contactez l'équipe AXSO.")}</div></div>
        ) : agence.statutLegal !== "verifie" && (
          <div className="axd-banner axd-banner--warning" role="status" style={{ marginBottom: 16 }}><div className="axd-banner__body"><b>{t("Agence en attente de vérification.")}</b> {t("Les boutiques pourront vous confier des courses dès que AXSO aura validé vos documents.")} <Link href="/transporteur" style={{ textDecoration: "underline" }}>{t("Envoyer mes documents")}</Link></div></div>
        )}
        {children}
      </EspaceAgenceShell>
    </I18nProvider>
  );
}
