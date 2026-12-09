"use client";
// Acheter un nom de domaine (lib/domaines-achat.ts) : recherche, prix en FCFA, paiement Mobile Money,
// puis suivi de l'achat jusqu'au branchement automatique sur la boutique.
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Banner, Card, Field } from "@/components/dashboard/design-system/components/primitives";
import { Badge } from "@/components/dashboard/design-system/components/Badge";
import { Button } from "@/components/dashboard/design-system/components/Button";
import { useT } from "@/components/I18nProvider";

type Offre = { domaine: string; disponible: boolean; premium: boolean; prixXaf: number; renouvellementXaf: number };
type Achat = { id: string; domaine: string; statut: string; prixXaf: number; expireLe: string | null; paiementId: string | null; erreur: string | null };

const STATUTS: Record<string, [string, "success" | "attention" | "critical" | "neutral"]> = {
  paiement: ["Paiement en attente", "attention"], enregistrement: ["Enregistrement en cours", "attention"],
  actif: ["Acheté", "success"], echec: ["Problème : notre équipe vous contacte", "critical"], abandonne: ["Paiement non abouti", "neutral"],
};
const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

export function AchatDomaine({ onAchete }: { onAchete: () => void }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [offres, setOffres] = useState<Offre[] | null>(null);
  const [choisi, setChoisi] = useState<Offre | null>(null);
  const [tel, setTel] = useState("");
  const [charge, setCharge] = useState(false);
  const [achats, setAchats] = useState<Achat[]>([]);
  const [renouveler, setRenouveler] = useState<string | null>(null);

  const relire = useCallback(async (id?: string) => {
    const r = await fetch(`/api/domaine/achat${id ? `?id=${encodeURIComponent(id)}` : ""}`).then((x) => x.json()).catch(() => null);
    if (r?.achats) setAchats(r.achats);
    return r?.achats as Achat[] | undefined;
  }, []);

  useEffect(() => { relire(new URLSearchParams(location.search).get("achat") ?? undefined); }, [relire]);

  // Paiement ou enregistrement en cours : on relit toutes les 5 s jusqu'à un état final.
  const enCours = achats.find((a) => a.statut === "paiement" || a.statut === "enregistrement");
  useEffect(() => {
    if (!enCours) return;
    const h = setInterval(async () => {
      const a = (await relire(enCours.paiementId ?? undefined))?.find((x) => x.id === enCours.id);
      if (a?.statut === "actif") { toast.success(t("Domaine acheté : il est en cours de branchement sur votre boutique")); onAchete(); }
    }, 5000);
    return () => clearInterval(h);
  }, [enCours, relire, onAchete, t]);

  async function chercher(e: React.FormEvent) {
    e.preventDefault(); setCharge(true); setChoisi(null);
    const r = await fetch(`/api/domaine/recherche?q=${encodeURIComponent(q)}`).then((x) => x.json()).catch(() => ({ error: t("Recherche indisponible") }));
    setCharge(false);
    if (r.error) { toast.error(r.error); return; }
    setOffres(r.offres);
  }

  async function payer(e: React.FormEvent) {
    e.preventDefault(); if (!choisi) return; setCharge(true);
    const r = await fetch("/api/domaine/achat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domaine: choisi.domaine, telephone: tel }) }).then((x) => x.json()).catch(() => ({ error: t("Paiement indisponible") }));
    setCharge(false);
    if (r.error) { toast.error(r.error); return; }
    toast.success(t("Validez le paiement sur votre téléphone"));
    setChoisi(null); setOffres(null); relire(r.id);
  }

  async function envoyer(corps: Record<string, string>) {
    setCharge(true);
    const r = await fetch("/api/domaine/achat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }).then((x) => x.json()).catch(() => ({ error: t("Service indisponible") }));
    setCharge(false);
    if (r.error) toast.error(r.error);
    return r.error ? null : r;
  }

  async function code(achatId: string) {
    const r = await envoyer({ action: "code", achatId });
    if (r?.code) { navigator.clipboard?.writeText(r.code).catch(() => {}); toast.success(`${t("Code de transfert copié")} : ${r.code}`, { duration: 15000 }); }
  }

  async function payerRenouvellement(e: React.FormEvent) {
    e.preventDefault(); if (!renouveler) return;
    const r = await envoyer({ action: "renouveler", achatId: renouveler, telephone: tel });
    if (r) { toast.success(t("Validez le paiement sur votre téléphone")); setRenouveler(null); relire(r.id); }
  }

  return (
    <Card title={t("Acheter un nom de domaine")}>
      <div style={{ display: "grid", gap: "var(--space-300)" }}>
        {achats.length > 0 && (
          <div style={{ display: "grid", gap: "var(--space-200)" }}>
            {achats.map((a) => (
              <div key={a.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span><strong>{a.domaine}</strong> · {fcfa(a.prixXaf)}{a.expireLe ? ` · ${t("expire le")} ${new Date(a.expireLe).toLocaleDateString("fr-FR")}` : ""}</span>
                <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Badge tone={STATUTS[a.statut]?.[1] ?? "neutral"}>{t(STATUTS[a.statut]?.[0] ?? a.statut)}</Badge>
                  {a.statut === "actif" && <Button variant="plain" onClick={() => setRenouveler(renouveler === a.id ? null : a.id)}>{t("Renouveler")}</Button>}
                  {a.statut === "actif" && <Button variant="plain" onClick={() => code(a.id)}>{t("Code de transfert")}</Button>}
                </span>
              </div>
            ))}
          </div>
        )}
        {renouveler && (
          <form onSubmit={payerRenouvellement} style={{ display: "grid", gap: "var(--space-200)" }}>
            <Field label={t("Numéro Mobile Money pour le renouvellement d'un an")}>
              {(p) => <input {...p} className="axd-input" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="+237 6XX XX XX XX" inputMode="tel" />}
            </Field>
            <div><Button variant="primary" type="submit" loading={charge} disabled={!tel.trim()}>{t("Payer le renouvellement")}</Button></div>
          </form>
        )}
        <form onSubmit={chercher} style={{ display: "grid", gap: "var(--space-200)" }}>
          <Field label={t("Nom souhaité")} help={t("Prix du registraire, sans frais AXSO. Le domaine est enregistré à votre nom et branché automatiquement sur votre boutique.")}>
            {(p) => <input {...p} className="axd-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("maboutique")} autoCapitalize="none" />}
          </Field>
          <div><Button type="submit" loading={charge && !choisi} disabled={!q.trim()}>{t("Rechercher")}</Button></div>
        </form>
        {offres && (
          <div style={{ display: "grid", gap: "var(--space-200)" }}>
            {offres.map((o) => (
              <div key={o.domaine} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span><strong>{o.domaine}</strong>{o.disponible ? ` · ${fcfa(o.prixXaf)} ${t("la 1re année")}, ${t("puis")} ${fcfa(o.renouvellementXaf)}/${t("an")}` : ""}</span>
                {o.disponible ? <Button variant={choisi?.domaine === o.domaine ? "primary" : "default"} onClick={() => setChoisi(o)}>{t("Choisir")}</Button> : <Badge tone="neutral">{t(o.premium ? "Premium" : "Déjà pris")}</Badge>}
              </div>
            ))}
          </div>
        )}
        {choisi && (
          <form onSubmit={payer} style={{ display: "grid", gap: "var(--space-200)" }}>
            <Field label={t("Numéro Mobile Money")} help={`${choisi.domaine} · ${fcfa(choisi.prixXaf)}`}>
              {(p) => <input {...p} className="axd-input" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="+237 6XX XX XX XX" inputMode="tel" />}
            </Field>
            <Banner>{t("Le renouvellement se paie chaque année depuis cette page. Vous pouvez à tout moment récupérer le code de transfert pour partir avec votre domaine.")}</Banner>
            <div><Button variant="primary" type="submit" loading={charge} disabled={!tel.trim()}>{t("Payer et acheter")}</Button></div>
          </form>
        )}
      </div>
    </Card>
  );
}
