"use client";
// Actions de l'espace agence : assigner/rendre une course, valider/suspendre un livreur, inviter.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/dashboard/design-system/components/Button";
import { useT } from "@/components/I18nProvider";

async function appel(url: string, method: string, body: unknown) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Action impossible");
  return d;
}

export type LivreurChoix = { id: string; nom: string; disponible: boolean; enCours: number };

export function AssignerCourseAgence({ commandeId, livreurs, livreurActuelId }: { commandeId: string; livreurs: LivreurChoix[]; livreurActuelId: string | null }) {
  const t = useT();
  const router = useRouter();
  const [choix, setChoix] = useState(livreurActuelId ?? "");
  const [envoi, setEnvoi] = useState(false);
  const agir = async (fn: () => Promise<unknown>, ok: string) => {
    setEnvoi(true);
    try { await fn(); toast.success(t(ok)); router.refresh(); } catch (e: any) { toast.error(t(e.message)); } finally { setEnvoi(false); }
  };
  if (!livreurs.length) return <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Aucun livreur actif : validez ou invitez vos livreurs.")}</p>;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <select className="axd-input" style={{ flex: "1 1 180px", minWidth: 0 }} aria-label={t("Livreur")} value={choix} onChange={(e) => setChoix(e.target.value)}>
        <option value="">{t("Choisir un livreur")}</option>
        {livreurs.map((l) => <option key={l.id} value={l.id}>{l.nom} · {l.disponible ? (l.enCours ? t("{0} course(s) en cours", l.enCours) : t("Libre")) : t("Hors service")}</option>)}
      </select>
      <Button variant="primary" loading={envoi} disabled={!choix || choix === livreurActuelId}
        onClick={() => agir(() => appel(`/api/agence/courses/${commandeId}`, "PATCH", { livreurId: choix }), livreurActuelId ? "Course réassignée" : "Course assignée")}>
        {t(livreurActuelId ? "Réassigner" : "Assigner")}
      </Button>
      <Button variant="plain" disabled={envoi}
        onClick={() => { const motif = window.prompt(t("Pourquoi rendez-vous cette course à la boutique ?")); if (motif !== null) agir(() => appel(`/api/agence/courses/${commandeId}`, "POST", { action: "rendre", motif }), "Course rendue à la boutique"); }}>
        {t("Rendre la course")}
      </Button>
    </div>
  );
}

export function ActionsLivreurAgence({ livreurId, actif }: { livreurId: string; actif: boolean }) {
  const t = useT();
  const router = useRouter();
  const [envoi, setEnvoi] = useState(false);
  const agir = async (action: "valider" | "suspendre") => {
    setEnvoi(true);
    try { await appel(`/api/agence/livreurs/${livreurId}`, "PATCH", { action }); toast.success(t(action === "valider" ? "Livreur activé" : "Livreur suspendu")); router.refresh(); }
    catch (e: any) { toast.error(t(e.message)); } finally { setEnvoi(false); }
  };
  return actif
    ? <Button size="sm" variant="critical" loading={envoi} onClick={() => agir("suspendre")}>{t("Suspendre")}</Button>
    : <Button size="sm" variant="primary" loading={envoi} onClick={() => agir("valider")}>{t("Valider")}</Button>;
}

/** Lien d'invitation : copié, ou envoyé sur WhatsApp au numéro du livreur. */
export function InvitationLivreurs({ chemin, agenceNom }: { chemin: string; agenceNom: string }) {
  const t = useT();
  const [tel, setTel] = useState("");
  const lien = typeof window === "undefined" ? chemin : `${window.location.origin}${chemin}`;
  const texte = t("Rejoignez {0} sur AXSO pour recevoir vos courses : {1}", agenceNom, lien);
  const numero = tel.replace(/\D/g, "");
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input className="axd-input" readOnly value={lien} aria-label={t("Lien d'invitation")} style={{ flex: "1 1 220px", minWidth: 0 }} onFocus={(e) => e.target.select()} />
        <Button onClick={() => navigator.clipboard.writeText(lien).then(() => toast.success(t("Lien copié")), () => toast.error(t("Copie impossible")))}>{t("Copier")}</Button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input className="axd-input" type="tel" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder={t("Téléphone du livreur, avec l'indicatif")} aria-label={t("Téléphone du livreur")} style={{ flex: "1 1 220px", minWidth: 0 }} />
        <Button variant="primary" disabled={numero.length < 8} href={`https://wa.me/${numero}?text=${encodeURIComponent(texte)}`} external>{t("Envoyer sur WhatsApp")}</Button>
      </div>
    </div>
  );
}
