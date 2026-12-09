"use client";

// « Être prévenu ici » sur la page de suivi : le client (sans compte) reçoit chaque étape de sa
// commande en notification de l'appareil, même la page fermée (public/sw.js, /api/push/suivi).
// iPhone/iPad : seulement depuis l'écran d'accueil (règle d'Apple), on l'explique.
import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { useT } from "@/components/I18nProvider";

type Etat = "chargement" | "absent" | "ios" | "refuse" | "inactif" | "actif";

const cleEnOctets = (b64: string) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const memoire = (token: string) => `axso_suivi_push_${token.slice(0, 12)}`;

export function AbonnementSuivi({ token }: { token: string }) {
  const t = useT();
  const [etat, setEtat] = useState<Etat>("chargement");
  const [info, setInfo] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const installee = matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setEtat(ios && !installee ? "ios" : "absent");
    if (Notification.permission === "denied") return setEtat("refuse");
    let actif = false;
    try { actif = Notification.permission === "granted" && localStorage.getItem(memoire(token)) === "1"; } catch { /* stockage indisponible */ }
    setEtat(actif ? "actif" : "inactif");
  }, [token]);

  async function activer() {
    setOccupe(true); setInfo(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setEtat("refuse");
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const reg = await navigator.serviceWorker.ready;
      const { cle } = await (await fetch("/api/push")).json().catch(() => ({}));
      if (!cle) throw new Error(t("Notifications indisponibles pour le moment"));
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleEnOctets(cle) });
      const r = await fetch("/api/push/suivi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, chemin: location.pathname, abonnement: sub.toJSON() }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur ?? t("Activation impossible"));
      try { localStorage.setItem(memoire(token), "1"); } catch { /* stockage indisponible */ }
      setEtat("actif");
    } catch (e) {
      setInfo(e instanceof Error ? e.message : t("Activation impossible"));
    } finally { setOccupe(false); }
  }

  if (etat === "chargement" || etat === "absent") return null;
  const texte = etat === "actif" ? t("Vous serez prévenu ici à chaque étape de votre commande.")
    : etat === "ios" ? t("Sur iPhone : touchez Partager puis « Sur l'écran d'accueil », ouvrez cette page depuis l'icône, puis activez les notifications.")
    : etat === "refuse" ? t("Notifications bloquées : autorisez-les pour ce site dans les réglages du navigateur.")
    : t("Recevez chaque étape de votre commande sur cet appareil, même la page fermée.");
  return <section className="axs-suivi-card" aria-live="polite">
    <h2><BellRing size={18}/>{t("Être prévenu ici")}</h2>
    <p>{texte}</p>
    {info && <p role="alert">{info}</p>}
    {etat === "inactif" && <button className="axs-suivi-action" onClick={activer} disabled={occupe}>{occupe ? t("Activation…") : t("Activer les notifications")}</button>}
  </section>;
}
