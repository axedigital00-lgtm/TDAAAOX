"use client";
// Stella a reconnu le produit et propose son bouton d'achat et les informations à demander au client.
// Le marchand retouche, accepte ou refuse : rien n'est enregistré avant.
import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AxiaMark } from "@/components/dashboard/design-system/icons/Icon";
import { useT } from "@/components/I18nProvider";
import type { ChampCommande, Reglages } from "@/lib/reglages-produit";

export function PropositionStella({ produitId, onApplique }: { produitId: string; onApplique: (r: { bouton: string; champs: ChampCommande[] }) => void }) {
  const t = useT();
  const [p, setP] = useState<Reglages | null>(null);
  const [gardes, setGardes] = useState<boolean[]>([]);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let annule = false;
    fetch(`/api/produits/${produitId}/proposition`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (annule || !d?.proposition) return;
      setP(d.proposition);
      setGardes(d.proposition.champs.map(() => true));
    }).catch(() => {});
    return () => { annule = true; };
  }, [produitId]);

  if (!p) return null;

  async function decider(decision: "accepte" | "refuse") {
    setEnvoi(true);
    const champs = p!.champs.filter((_, i) => gardes[i]);
    const r = await fetch(`/api/produits/${produitId}/proposition`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, bouton: p!.bouton, champs }),
    }).catch(() => null);
    setEnvoi(false);
    if (!r?.ok) return void toast.error(t("Erreur lors de la sauvegarde"));
    if (decision === "accepte") { onApplique({ bouton: p!.bouton.trim(), champs }); toast.success(t("C'est appliqué sur votre fiche produit")); }
    setP(null);
  }

  return (
    <section className="axd-card axd-card--pad" aria-labelledby="proposition-stella" style={{ display: "grid", gap: 12, padding: 16 }}>
      <div>
        <h2 id="proposition-stella" style={{ margin: 0, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 8, color: "var(--color-text-strong)" }}><AxiaMark size={20} />{t("Stella a reconnu votre produit")}</h2>
        <p className="axd-muted" style={{ margin: "4px 0 0" }}>{t(p.raison)} {t("Rien n'est changé sans votre accord.")}</p>
      </div>
      <div>
        <label htmlFor="ps-bouton" className="axd-field__label">{t("Texte du bouton d'achat")}</label>
        <input id="ps-bouton" className="axd-input" style={{ width: "100%", maxWidth: 360, minHeight: 44 }} maxLength={40} value={p.bouton} onChange={(e) => setP({ ...p, bouton: e.target.value })} />
      </div>
      <div>
        <span className="axd-field__label">{t("À demander au client quand il commande")}</span>
        {p.champs.length ? p.champs.map((c, i) => (
          <label key={c.label} style={{ display: "flex", gap: 10, alignItems: "flex-start", minHeight: 40, padding: "8px 0", cursor: "pointer" }}>
            <input type="checkbox" checked={gardes[i]} onChange={() => setGardes((g) => g.map((x, j) => (j === i ? !x : x)))} style={{ marginTop: 3 }} />
            <span>{t(c.label)}<small className="axd-muted" style={{ display: "block" }}>{c.options?.length ? c.options.map((o) => t(o)).join(", ") + " · " : ""}{c.requis ? t("Obligatoire") : t("Optionnel")}</small></span>
          </label>
        )) : <p className="axd-muted" style={{ margin: 0 }}>{t("Rien de plus : son nom et son contact suffisent.")}</p>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="axd-btn axd-btn--primary" style={{ minHeight: 44 }} disabled={envoi || !p.bouton.trim()} onClick={() => decider("accepte")}>{envoi ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{t("Appliquer")}</button>
        <button type="button" className="axd-btn" style={{ minHeight: 44 }} disabled={envoi} onClick={() => decider("refuse")}>{t("Non merci")}</button>
      </div>
    </section>
  );
}
