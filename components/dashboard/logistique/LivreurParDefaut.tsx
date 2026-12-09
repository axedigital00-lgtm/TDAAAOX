"use client";
// Réglage « Livraison par défaut » : appliqué quand une commande est confirmée sans livreur.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card } from "@/components/dashboard/design-system/components/primitives";
import { useT } from "@/components/I18nProvider";

type Options = { livreurs: { id: string; nom: string; type: "boutique" | "independant" }[]; agences: { id: string; nom: string }[] };
const valeurDe = (d: any) => (d?.mode === "livreur" ? `livreur:${d.livreurId}` : d?.mode === "agence" ? `agence:${d.agenceId}` : "moi_meme");

export function LivreurParDefaut() {
  const t = useT();
  const [options, setOptions] = useState<Options | null>(null);
  const [valeur, setValeur] = useState("moi_meme");
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => {
    fetch("/api/livraison/livreur-defaut").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { setOptions(d); setValeur(valeurDe(d.defaut)); } }).catch(() => {});
  }, []);
  if (!options) return null;

  async function changer(v: string) {
    const avant = valeur;
    setValeur(v); setEnvoi(true);
    const [mode, id] = v.split(":");
    try {
      const r = await fetch("/api/livraison/livreur-defaut", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mode === "livreur" ? { mode, livreurId: id } : mode === "agence" ? { mode, agenceId: id } : { mode: "moi_meme" }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Enregistrement impossible");
      toast.success(t("Livraison par défaut enregistrée"));
    } catch (e: any) { setValeur(avant); toast.error(t(e.message)); } finally { setEnvoi(false); }
  }

  const miens = options.livreurs.filter((l) => l.type === "boutique"), independants = options.livreurs.filter((l) => l.type === "independant");
  return (
    <Card title={t("Livraison par défaut")}>
      <p className="axd-muted" style={{ margin: "0 0 10px", fontSize: 13 }}>{t("Appliquée à chaque commande confirmée sans livreur. Vous pouvez toujours changer commande par commande.")}</p>
      <select className="axd-input" aria-label={t("Livraison par défaut")} value={valeur} disabled={envoi} onChange={(e) => changer(e.target.value)} style={{ width: "100%" }}>
        <option value="moi_meme">{t("Je livre moi-même")}</option>
        {miens.length > 0 && <optgroup label={t("Mes livreurs")}>{miens.map((l) => <option key={l.id} value={`livreur:${l.id}`}>{l.nom}</option>)}</optgroup>}
        {independants.length > 0 && <optgroup label={t("Indépendants")}>{independants.map((l) => <option key={l.id} value={`livreur:${l.id}`}>{l.nom}</option>)}</optgroup>}
        {options.agences.length > 0 && <optgroup label={t("Agences")}>{options.agences.map((a) => <option key={a.id} value={`agence:${a.id}`}>{a.nom}</option>)}</optgroup>}
      </select>
    </Card>
  );
}
