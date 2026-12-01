"use client";
// Un service suivi : feu, jauge, historique 30 jours, relevé et abonnement modifiable.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/I18nProvider";
import type { LigneService } from "@/lib/services-suivi/vue";

type S = Omit<LigneService, "releveAt" | "epuiseAt" | "echeance"> & { releveAt: string | null; epuiseAt: string | null; echeance: string | null };
const COULEUR = { vert: "#22c55e", orange: "#f59e0b", rouge: "#ef4444", gris: "#9ca3af" };
const ETAT = { vert: "En ordre", orange: "À surveiller", rouge: "En panne ou épuisé", gris: "Non configuré" };

export function FicheService({ s }: { s: S }) {
  const t = useT(), routeur = useRouter();
  const [ouvert, setOuvert] = useState(false), [envoi, setEnvoi] = useState(false), [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState({ offre: s.offre ?? "", prix: s.prix?.toString() ?? "", devise: s.devise, echeance: s.echeance ? new Date(new Date(s.echeance).getTime() - new Date(s.echeance).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "", plafond: s.plafond?.toString() ?? "" });
  const agir = async (corps: object) => {
    setEnvoi(true); setErreur(null);
    try {
      const r = await fetch("/api/admin/services", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ service: s.id, ...corps }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Enregistrement impossible");
      setOuvert(false); routeur.refresh();
    } catch (e) { setErreur(t(e instanceof Error ? e.message : "Enregistrement impossible")); }
    finally { setEnvoi(false); }
  };
  const nombre = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const max = Math.max(1, ...s.historique.map((h) => h.appels));
  const pct = s.plafond && s.consomme != null ? Math.min(100, (s.consomme / s.plafond) * 100) : null;
  const heure = (d: string) => new Date(d).toLocaleString(t.loc, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <article className="cc-card p-4 min-w-0" style={{ display: "grid", gap: 10, alignContent: "start" }}>
      <header style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span aria-hidden style={{ width: 12, height: 12, borderRadius: 6, background: COULEUR[s.feu], flex: "none", marginTop: 5 }} />
        <div style={{ minWidth: 0, flex: 1 }}><h3 className="font-semibold">{s.nom}</h3><p className="cc-muted text-[12px]">{t(s.role)}</p></div>
        <span className="text-[12px] font-medium" style={{ color: COULEUR[s.feu], whiteSpace: "nowrap" }}>{t(ETAT[s.feu])}</span>
      </header>
      {pct !== null && <div><div role="progressbar" aria-label={t("Quota utilisé")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} style={{ height: 8, borderRadius: 99, background: "rgba(128,128,128,.2)" }}><div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: pct >= 90 ? COULEUR.rouge : pct >= 70 ? COULEUR.orange : COULEUR.vert }} /></div>
        <p className="cc-faint text-[11px] mt-1">{t("{0} sur {1}", Math.round(s.consomme!).toLocaleString("fr-FR"), s.plafond!.toLocaleString("fr-FR"))} {t(s.unite ?? "")} · {t(s.periode === "jour" ? "par jour, recharge à 00 h UTC" : "par mois")}</p></div>}
      <dl className="text-[12px]" style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "3px 12px" }}>
        {s.lignes.map((x) => <FragmentLigne key={x.nom} nom={t(x.nom)} valeur={x.valeur} />)}
        {s.appels > 0 && <><FragmentLigne nom={t(s.periode === "jour" ? "Appels aujourd'hui" : "Appels ce mois")} valeur={s.appels.toLocaleString("fr-FR")} /><FragmentLigne nom={t("Échecs")} valeur={String(s.echecs)} /><FragmentLigne nom={t("Refus de quota")} valeur={String(s.quotas)} />{s.dureeMoyenne !== null && <FragmentLigne nom={t("Durée moyenne")} valeur={`${(s.dureeMoyenne / 1000).toFixed(1)} s`} />}</>}
        {s.secours && <FragmentLigne nom={t("Secours")} valeur={t(s.secours)} />}
        {s.offre && <FragmentLigne nom={t("Offre")} valeur={s.offre} />}
        {s.prix !== null && <FragmentLigne nom={t("Prix par mois")} valeur={`${s.prix} ${s.devise}${s.prixXaf !== null && s.devise !== "XAF" ? ` (${Math.round(s.prixXaf).toLocaleString("fr-FR")} FCFA)` : ""}`} />}
        {s.echeance && <FragmentLigne nom={t("Échéance")} valeur={`${s.echeance.slice(0, 10)} (${t("{0} j", s.echeanceJours ?? 0)})`} />}
      </dl>
      {s.epuiseAt && <p className="text-[12px]" style={{ color: COULEUR.rouge }}>{t("Dernier refus de quota : {0}", heure(s.epuiseAt))}</p>}
      {s.erreur && <p className="text-[12px]" style={{ color: COULEUR.orange }}>{t("Relevé impossible : {0}", s.erreur)}</p>}
      {!s.configure && <p className="cc-faint text-[12px]">{t("Variables attendues :")} {s.variables.join(", ")}</p>}
      {s.historique.length > 1 && <div aria-label={t("Appels sur 30 jours")} role="img" style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 36 }}>{s.historique.map((h) => <span key={h.jour} title={`${h.jour} : ${h.appels}`} style={{ flex: 1, maxWidth: 14, height: `${Math.max(6, (h.appels / max) * 100)}%`, borderRadius: 2, background: h.echecs > h.appels / 2 ? COULEUR.rouge : "currentColor", opacity: 0.55 }} />)}</div>}
      <footer style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <a className="cc-btn cc-btn-sm" href={s.lien} target="_blank" rel="noreferrer">{t("Ouvrir le service")}</a>
        {s.releveAuto && s.configure && <button type="button" className="cc-btn cc-btn-ghost cc-btn-sm" disabled={envoi} onClick={() => agir({ action: "relever" })}>{t("Relever")}</button>}
        <button type="button" className="cc-btn cc-btn-ghost cc-btn-sm" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>{t("Abonnement et plafond")}</button>
        {s.releveAt && <span className="cc-faint text-[11px]">{t("Relevé le {0}", heure(s.releveAt))}</span>}
      </footer>
      {ouvert && <form style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" }} onSubmit={(e) => { e.preventDefault(); agir({ action: "abonnement", offre: f.offre.trim() || null, prix: nombre(f.prix), devise: f.devise, echeance: f.echeance ? new Date(f.echeance).toISOString() : null, plafond: nombre(f.plafond) }); }}>
        {([["offre", "Offre", "text"], ["prix", "Prix par mois", "text"], ["echeance", "Échéance", "datetime-local"], ["plafond", "Plafond", "text"]] as const).map(([k, nom, type]) => <label key={k} className="text-[12px]" style={{ display: "grid", gap: 4 }}>{t(nom)}<input className="cc-input" style={{ fontSize: 16 }} type={type} inputMode={k === "prix" || k === "plafond" ? "decimal" : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label className="text-[12px]" style={{ display: "grid", gap: 4 }}>{t("Devise")}<select className="cc-input" style={{ fontSize: 16 }} value={f.devise} onChange={(e) => setF({ ...f, devise: e.target.value })}>{["USD", "EUR", "XAF", "XOF"].map((d) => <option key={d}>{d}</option>)}</select></label>
        <div style={{ alignSelf: "end" }}><button className="cc-btn cc-btn-sm" disabled={envoi}>{t("Enregistrer")}</button></div>
      </form>}
      {erreur && <p role="alert" className="text-[12px]" style={{ color: COULEUR.rouge }}>{erreur}</p>}
    </article>
  );
}
const FragmentLigne = ({ nom, valeur }: { nom: string; valeur: string }) => <><dt className="cc-muted">{nom}</dt><dd className="cc-num" style={{ margin: 0, textAlign: "right" }}>{valeur}</dd></>;
