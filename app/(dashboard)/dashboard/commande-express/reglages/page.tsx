"use client";
// Réglages avancés Releasit COD AXSO : équipe de confirmation et tourniquet, scripts d'appel (par défaut et
// par produit), réputation partagée entre boutiques AXSO, code de vérification WhatsApp avant commande.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader, Card, Button, Banner, Toggle, Badge } from "@/components/dashboard/design-system";
import { OngletsCommandeExpress } from "@/components/dashboard/commande-express/OngletsApp";
import { useT } from "@/components/I18nProvider";

type Donnees = {
  equipe: { tourniquet: boolean; agents: string[] }; scripts: { defaut?: string; parProduit?: Record<string, string> };
  reputationPartagee: boolean; otp: { actif: boolean; seuil: number; siRisque: boolean }; whatsapp: boolean;
  membres: { userId: string; nom: string }[]; produits: { id: string; nom: string }[];
};

export default function ReglagesReleasitPage() {
  const t = useT();
  const [d, setD] = useState<Donnees | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [produitScript, setProduitScript] = useState("");
  const charger = useCallback(() => fetch("/api/commande-express/avance").then((r) => (r.ok ? r.json() : null)).then((x) => x && setD(x)), []);
  useEffect(() => { charger(); }, [charger]);

  const enregistrer = async (maj: Record<string, unknown>, ok = "Réglages enregistrés") => {
    setEnvoi(true);
    try {
      const r = await fetch("/api/commande-express/avance", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(maj) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Enregistrement impossible");
      setD(x); toast.success(t(ok));
    } catch (e) { toast.error(t(e instanceof Error ? e.message : "Enregistrement impossible")); }
    finally { setEnvoi(false); }
  };

  if (!d) return <Page width="narrow"><PageHeader icon="gear" title={t("Réglages")} /><Card><p className="axd-muted" style={{ margin: 0 }}>{t("Chargement...")}</p></Card></Page>;
  const s = d.scripts;

  return (
    <Page width="narrow">
      <PageHeader icon="gear" title={t("Réglages")} backHref="/dashboard/commande-express" />
      <OngletsCommandeExpress />
      <div style={{ display: "grid", gap: "var(--space-400)", marginTop: "var(--space-400)" }}>
        <Card title={t("Équipe de confirmation")} actions={<Toggle checked={d.equipe.tourniquet} disabled={envoi} label={t("Attribution automatique")} onChange={(v) => enregistrer({ equipe: { ...d.equipe, tourniquet: v } }, v ? "Attribution automatique activée" : "Attribution automatique arrêtée")} />}>
          <div style={{ display: "grid", gap: 10 }}>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Chaque nouvelle commande est attribuée à tour de rôle aux personnes cochées. Chacune voit « Mes appels » dans le centre de confirmation. Ajoutez des membres dans Paramètres → Équipe.")}</p>
            {d.membres.map((m) => {
              const coche = d.equipe.agents.includes(m.userId);
              return (
                <label key={m.userId} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
                  <input type="checkbox" checked={coche} disabled={envoi} onChange={() => enregistrer({ equipe: { ...d.equipe, agents: coche ? d.equipe.agents.filter((a) => a !== m.userId) : [...d.equipe.agents, m.userId] } })} style={{ width: 18, height: 18 }} />
                  {m.nom}
                </label>
              );
            })}
          </div>
        </Card>

        <Card title={t("Scripts d'appel")}>
          <div style={{ display: "grid", gap: 10 }}>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Affichés sur chaque commande dans le centre de confirmation. Variables : {nom}, {produits}, {total}.")}</p>
            <label style={{ display: "grid", gap: 6 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{t("Script par défaut")}</span>
              <textarea className="axd-input" rows={4} maxLength={2000} value={s.defaut ?? ""} onChange={(e) => setD({ ...d, scripts: { ...s, defaut: e.target.value } })} style={{ minHeight: 90, padding: 10 }}
                placeholder={t("Bonjour {nom}, ici la boutique. Vous avez commandé {produits} pour {total}. Je confirme l'adresse de livraison ?")} /></label>
            <label style={{ display: "grid", gap: 6 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{t("Script pour un produit")}</span>
              <select className="axd-input" value={produitScript} onChange={(e) => setProduitScript(e.target.value)}>
                <option value="">{t("Choisir…")}</option>
                {d.produits.map((p) => <option key={p.id} value={p.id}>{p.nom}{s.parProduit?.[p.id] ? " ★" : ""}</option>)}
              </select></label>
            {produitScript && <textarea className="axd-input" rows={4} maxLength={2000} value={s.parProduit?.[produitScript] ?? ""} onChange={(e) => setD({ ...d, scripts: { ...s, parProduit: { ...(s.parProduit ?? {}), [produitScript]: e.target.value } } })} style={{ minHeight: 90, padding: 10 }} placeholder={t("Questions à poser pour ce produit (taille, couleur, usage…)")} />}
            <div><Button variant="primary" loading={envoi} onClick={() => enregistrer({ scripts: { defaut: s.defaut || undefined, parProduit: Object.fromEntries(Object.entries(s.parProduit ?? {}).filter(([, v]) => v.trim())) } }, "Scripts enregistrés")}>{t("Enregistrer les scripts")}</Button></div>
          </div>
        </Card>

        <Card title={t("Code de vérification WhatsApp")} actions={<Toggle checked={d.otp.actif} disabled={envoi || !d.whatsapp} label={t("Code de vérification")} onChange={(v) => enregistrer({ otp: { ...d.otp, actif: v } })} />}>
          <div style={{ display: "grid", gap: 10 }}>
            {!d.whatsapp && <Banner tone="warning">{t("L'envoi WhatsApp d'AXSO n'est pas encore branché : le code sera disponible dès qu'il le sera.")}</Banner>}
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Le client reçoit un code à 6 chiffres sur WhatsApp et le saisit avant que la commande parte. Les faux numéros disparaissent. Si WhatsApp ne peut pas envoyer le code, la commande passe quand même.")}</p>
            <label style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14 }}>{t("Seulement au-dessus de")}
              <input className="axd-input" type="number" min={0} value={d.otp.seuil || ""} placeholder="0" onChange={(e) => setD({ ...d, otp: { ...d.otp, seuil: Math.max(0, Number(e.target.value) || 0) } })} style={{ width: 130 }} />{t("(0 : toutes les commandes)")}</label>
            <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={d.otp.siRisque} onChange={(e) => setD({ ...d, otp: { ...d.otp, siRisque: e.target.checked } })} style={{ width: 18, height: 18 }} />{t("Seulement si le risque est élevé")}</label>
            <div><Button disabled={envoi} onClick={() => enregistrer({ otp: d.otp })}>{t("Enregistrer")}</Button></div>
          </div>
        </Card>

        <Card title={t("Réputation partagée entre boutiques")} actions={<Toggle checked={d.reputationPartagee} disabled={envoi} label={t("Réputation partagée")} onChange={(v) => enregistrer({ reputationPartagee: v }, v ? "Réputation partagée activée" : "Réputation partagée désactivée")} />}>
          <div style={{ display: "grid", gap: 8 }}>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Quand un numéro a été signalé comme faux ou a refusé ses commandes chez d'autres boutiques AXSO, son score de risque augmente chez vous. Réciproque : vos signalements aident les autres boutiques qui ont choisi l'option.")}</p>
            <Badge tone="info">{t("Aucune donnée n'est partagée : seulement le nombre de boutiques ayant signalé le numéro.")}</Badge>
          </div>
        </Card>
      </div>
    </Page>
  );
}
