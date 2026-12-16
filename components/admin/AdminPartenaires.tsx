"use client";
// Partenaires Axso (Admin › Affiliés) : l'admin génère des liens d'invitation /p/{jeton} ; qui s'inscrit
// par l'un d'eux devient Partenaire et touche 5 % de chaque abonnement de ses filleuls (lib/parrainage.ts).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useT } from "@/components/I18nProvider";

export interface LigneLien { code: string; libelle: string; usageUnique: boolean; revoque: boolean; creeLe: string; inscrits: number }
export interface LignePartenaire { userId: string; nom: string; email: string; lien: string | null; filleuls: number; commissions: string; actif: boolean }

const carte = { background: "#1A1A1A", borderColor: "rgba(255,255,255,0.08)" };
const bouton = "text-xs font-semibold rounded-lg px-3 py-1.5 disabled:opacity-50";

export function AdminPartenaires({ liens, partenaires, base, peutModifier }: { liens: LigneLien[]; partenaires: LignePartenaire[]; base: string; peutModifier: boolean }) {
  const t = useT();
  const router = useRouter();
  const [libelle, setLibelle] = useState("");
  const [usageUnique, setUsageUnique] = useState(false);
  const [enCours, setEnCours] = useState(false);

  async function envoyer(corps: object, question?: string) {
    if (question && !window.confirm(question)) return;
    setEnCours(true);
    try {
      const res = await fetch("/api/admin/partenaires", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || t("Erreur"));
      if (r.lien && !r.lien.revoque) { await navigator.clipboard?.writeText(`${base}/p/${r.lien.code}`).catch(() => {}); toast.success(t("Lien créé et copié")); setLibelle(""); }
      else toast.success(t("C'est fait"));
      router.refresh();
    } catch (e) { toast.error((e as Error).message); }
    finally { setEnCours(false); }
  }
  const copier = (code: string) => navigator.clipboard?.writeText(`${base}/p/${code}`).then(() => toast.success(t("Lien copié")));

  return (
    <div className="rounded-2xl p-6 border space-y-6" style={carte}>
      <div>
        <h2 className="font-semibold" style={{ color: "#ffffff" }}>{t("Partenaires Axso")}</h2>
        <p className="text-xs mt-1" style={{ color: "#AAAAAA" }}>{t("Qui s'inscrit par un lien Partenaire touche 5 % de chaque abonnement payé par ses filleuls (les autres comptes : 20 % du premier abonnement seulement).")}</p>
      </div>

      {peutModifier && (
        <div className="flex flex-wrap items-center gap-3">
          <input value={libelle} onChange={(e) => setLibelle(e.target.value)} maxLength={80} placeholder={t("Pour qui ? (facultatif)")} className="text-sm rounded-lg px-3 py-1.5 bg-transparent border" style={{ borderColor: "rgba(255,255,255,0.15)", color: "#fff" }} />
          <label className="flex items-center gap-2 text-xs" style={{ color: "#DDDDDD" }}><input type="checkbox" checked={usageUnique} onChange={(e) => setUsageUnique(e.target.checked)} />{t("Usage unique")}</label>
          <button disabled={enCours} onClick={() => envoyer({ action: "creer", libelle, usageUnique })} className={bouton} style={{ background: "#F5A623", color: "#111" }}>{t("Générer un lien Partenaire")}</button>
        </div>
      )}

      <div className="overflow-x-auto">
        <h3 className="text-sm font-semibold mb-2" style={{ color: "#ffffff" }}>{t("Liens d'invitation")}</h3>
        {liens.length === 0 ? <p className="text-sm" style={{ color: "#AAAAAA" }}>{t("Aucun lien pour l'instant.")}</p> : (
          <table className="w-full text-sm min-w-[640px]">
            <thead><tr className="text-left text-xs" style={{ color: "#888888" }}>{["Lien", "Pour", "Inscrits", "État", ""].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h && t(h)}</th>)}</tr></thead>
            <tbody>{liens.map((l) => (
              <tr key={l.code} className="border-t" style={{ borderColor: "rgba(255,255,255,0.06)", color: "#DDDDDD" }}>
                <td className="py-2 pr-3 font-mono text-xs">{base.replace(/^https?:\/\//, "")}/p/{l.code}</td>
                <td className="py-2 pr-3">{l.libelle || "—"}{l.usageUnique && <span className="text-xs ml-2" style={{ color: "#888" }}>({t("usage unique")})</span>}</td>
                <td className="py-2 pr-3">{l.inscrits}</td>
                <td className="py-2 pr-3"><span className="text-xs font-semibold" style={{ color: l.revoque ? "#DC2626" : l.usageUnique && l.inscrits ? "#AAAAAA" : "#16A34A" }}>{t(l.revoque ? "Révoqué" : l.usageUnique && l.inscrits ? "Utilisé" : "Actif")}</span></td>
                <td className="py-2 text-right whitespace-nowrap">
                  {!l.revoque && <button onClick={() => copier(l.code)} className={bouton} style={{ color: "#F5A623" }}>{t("Copier")}</button>}
                  {!l.revoque && peutModifier && <button disabled={enCours} onClick={() => envoyer({ action: "revoquer", code: l.code }, t("Révoquer ce lien ? Il ne fera plus de nouveaux Partenaires."))} className={bouton} style={{ color: "#DC2626" }}>{t("Révoquer")}</button>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      <div className="overflow-x-auto">
        <h3 className="text-sm font-semibold mb-2" style={{ color: "#ffffff" }}>{t("Partenaires")}</h3>
        {partenaires.length === 0 ? <p className="text-sm" style={{ color: "#AAAAAA" }}>{t("Aucun Partenaire pour l'instant.")}</p> : (
          <table className="w-full text-sm min-w-[640px]">
            <thead><tr className="text-left text-xs" style={{ color: "#888888" }}>{["Partenaire", "Filleuls", "Commissions", "Statut", ""].map((h) => <th key={h} className="pb-2 pr-3 font-medium">{h && t(h)}</th>)}</tr></thead>
            <tbody>{partenaires.map((p) => (
              <tr key={p.userId} className="border-t" style={{ borderColor: "rgba(255,255,255,0.06)", color: "#DDDDDD" }}>
                <td className="py-2 pr-3"><p className="font-medium" style={{ color: "#ffffff" }}>{p.nom}</p><p className="text-xs" style={{ color: "#888888" }}>{p.email}{p.lien ? ` · /p/${p.lien}` : ""}</p></td>
                <td className="py-2 pr-3">{p.filleuls}</td>
                <td className="py-2 pr-3">{p.commissions}</td>
                <td className="py-2 pr-3"><span className="text-xs font-semibold" style={{ color: p.actif ? "#16A34A" : "#AAAAAA" }}>{t(p.actif ? "Partenaire" : "Statut retiré")}</span></td>
                <td className="py-2 text-right">{p.actif && peutModifier && <button disabled={enCours} onClick={() => envoyer({ action: "retirer", userId: p.userId }, t("Retirer le statut Partenaire ? Ses filleuls ne lui rapporteront plus 5 % ; seul un premier abonnement encore jamais payé lui rapportera 20 %."))} className={bouton} style={{ color: "#DC2626" }}>{t("Retirer le statut")}</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
