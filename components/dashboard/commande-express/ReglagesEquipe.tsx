"use client";
// Tourniquet des agents et scripts d'appel du centre de confirmation.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Card, Toggle } from "@/components/dashboard/design-system";
import { useT } from "@/components/I18nProvider";

type Equipe = { tourniquet: { actif: boolean; agents: string[] }; scripts: { titre: string; texte: string }[]; agents: { id: string; nom: string }[]; modele: { titre: string; texte: string } };

export function ReglagesEquipe({ apres }: { apres: () => void }) {
  const t = useT();
  const [e, setE] = useState<Equipe | null>(null);
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { fetch("/api/commande-express/equipe").then((r) => (r.ok ? r.json() : null)).then(setE).catch(() => {}); }, []);
  if (!e) return null;
  const enregistrer = async () => {
    setEnvoi(true);
    try {
      const r = await fetch("/api/commande-express/equipe", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tourniquet: e.tourniquet, scripts: e.scripts.filter((s) => s.titre.trim() && s.texte.trim()) }) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Enregistrement impossible");
      setE(x); toast.success(t("Équipe enregistrée")); apres();
    } catch (err) { toast.error(t(err instanceof Error ? err.message : "Enregistrement impossible")); }
    finally { setEnvoi(false); }
  };
  const choisir = (id: string) => setE({ ...e, tourniquet: { ...e.tourniquet, agents: e.tourniquet.agents.includes(id) ? e.tourniquet.agents.filter((a) => a !== id) : [...e.tourniquet.agents, id] } });
  const majScript = (i: number, maj: Partial<{ titre: string; texte: string }>) => setE({ ...e, scripts: e.scripts.map((s, j) => (j === i ? { ...s, ...maj } : s)) });

  return (
    <details>
      <summary style={{ cursor: "pointer", fontWeight: 600, padding: "6px 0" }}>{t("Équipe et scripts d'appel")}</summary>
      <Card>
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div><div style={{ fontWeight: 600 }}>{t("Attribuer les commandes à tour de rôle")}</div><div className="axd-muted" style={{ fontSize: 13 }}>{t("Chaque nouvelle commande est confiée à l'agent suivant.")}</div></div>
            <Toggle checked={e.tourniquet.actif} label={t("Tourniquet")} onChange={(v) => setE({ ...e, tourniquet: { ...e.tourniquet, actif: v } })} />
          </div>
          {e.tourniquet.actif && <div style={{ display: "grid", gap: 8 }}>
            {e.agents.map((a) => <label key={a.id} style={{ display: "flex", gap: 10, alignItems: "center" }}><input type="checkbox" checked={e.tourniquet.agents.includes(a.id)} onChange={() => choisir(a.id)} style={{ width: 18, height: 18 }} />{a.nom}</label>)}
          </div>}
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ fontWeight: 600 }}>{t("Scripts d'appel")}</div>
            <div className="axd-muted" style={{ fontSize: 13 }}>{t("Mots remplacés automatiquement :")} {"{client} {boutique} {produits} {total} {ville} {numero}"}</div>
            {e.scripts.map((s, i) => (
              <div key={i} style={{ display: "grid", gap: 6, padding: 10, borderRadius: 10, border: "1px solid var(--color-border-secondary)" }}>
                <div style={{ display: "flex", gap: 6 }}><input className="axd-input" value={s.titre} maxLength={60} aria-label={t("Titre")} onChange={(x) => majScript(i, { titre: x.target.value })} /><button type="button" className="axd-icon-btn" aria-label={t("Retirer")} onClick={() => setE({ ...e, scripts: e.scripts.filter((_, j) => j !== i) })}>×</button></div>
                <textarea className="axd-input" rows={4} style={{ height: "auto", padding: 10 }} value={s.texte} maxLength={1500} aria-label={t("Texte du script")} onChange={(x) => majScript(i, { texte: x.target.value })} />
              </div>
            ))}
            {e.scripts.length < 8 && <div><Button size="sm" onClick={() => setE({ ...e, scripts: [...e.scripts, e.scripts.length ? { titre: "", texte: "" } : { titre: t(e.modele.titre), texte: t(e.modele.texte) }] })}>{t("Ajouter un script")}</Button></div>}
          </div>
          <div><Button variant="primary" loading={envoi} onClick={enregistrer}>{t("Enregistrer")}</Button></div>
        </div>
      </Card>
    </details>
  );
}
