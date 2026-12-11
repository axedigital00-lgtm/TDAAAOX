"use client";
import { useEffect, useState } from "react";
import { Loader2, MessageCircle, CheckCircle2, Truck, Check, XCircle, ScanLine, Bike } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { BarcodeCaptureModal } from "@/components/dashboard/BarcodeCaptureModal";
import { lireQrCode, MOTIF_MIN } from "@/lib/livraison-code";

// ── Pipeline linéaire simplifié ──────────────────────────────────────────────
// en_attente → confirmee → expediee → livree  (avec annulee comme sortie à tout moment)
// En interne on mappe "en_preparation" sur "expediee" pour ne pas casser les données.

const STATUT_LABEL: Record<string, string> = {
  en_attente:     "En attente",
  confirmee:      "Confirmée",
  en_preparation: "En préparation",
  expediee:       "En livraison",
  livree:         "Livrée",
  annulee:        "Annulée",
};

const STATUT_COLOR: Record<string, { dot: string; text: string; bg: string }> = {
  en_attente:     { dot: "#F5A623", text: "#111111", bg: "rgba(245,166,35,0.12)" },
  confirmee:      { dot: "#D4911A", text: "#111111", bg: "rgba(212,145,26,0.12)" },
  en_preparation: { dot: "#999999", text: "#111111", bg: "rgba(153,153,153,0.12)" },
  expediee:       { dot: "#666666", text: "#111111", bg: "rgba(102,102,102,0.10)" },
  livree:         { dot: "#34d399", text: "#064e3b", bg: "rgba(52,211,153,0.1)" },
  annulee:        { dot: "#f87171", text: "#7f1d1d", bg: "rgba(248,113,113,0.1)" },
};

// Prochaine action principale pour chaque statut
const NEXT_ACTION: Record<string, { label: string; nextStatut: string; icon: any }> = {
  en_attente:     { label: "Confirmer",      nextStatut: "confirmee", icon: Check },
  confirmee:      { label: "En livraison",   nextStatut: "expediee",  icon: Truck },
  en_preparation: { label: "En livraison",   nextStatut: "expediee",  icon: Truck },
  expediee:       { label: "Marquer livré",  nextStatut: "livree",    icon: CheckCircle2 },
};

const TERMINAL = new Set(["livree", "annulee"]);
const ANNULABLE = new Set(["en_attente", "confirmee", "en_preparation", "expediee", "tentative_echouee"]);

interface Props {
  commandeId: string;
  statutActuel: string;
  /** Payée en ligne : l'annulation rembourse le client et reprend la vente au portefeuille. */
  payeeEnLigne?: boolean;
  numero?: string;
  /** Code de remise envoyé au client : exigé pour marquer livrée (lib/livraison-code.ts). */
  codeRequis?: boolean;
  /** 5 codes faux : le marchand peut confirmer en donnant un motif. */
  codeBloque?: boolean;
  /** Écran de course quand personne n'est assigné : le marchand livre lui-même. */
  lienJeLivre?: string | null;
}

export function StatutCommandeSelector({ commandeId, statutActuel, payeeEnLigne = false, numero, codeRequis = false, codeBloque = false, lienJeLivre = null }: Props) {
  const t = useT();
  const router = useRouter();
  const [statut, setStatut] = useState(statutActuel);
  // Statut changé ailleurs (écran « Je livre moi-même », livreur, agence) : la page se relit
  // au retour sur l'onglet, et toutes les 15 s tant qu'une course est en cours.
  useEffect(() => setStatut(statutActuel), [statutActuel]);
  useEffect(() => {
    if (["livree", "annulee"].includes(statut)) return;
    const relire = () => { if (!document.hidden) router.refresh(); };
    const id = statut === "expediee" ? setInterval(relire, 15_000) : undefined;
    document.addEventListener("visibilitychange", relire);
    window.addEventListener("focus", relire);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", relire); window.removeEventListener("focus", relire); };
  }, [statut, router]);
  const [loading, setLoading] = useState(false);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const [notifEnvoyee, setNotifEnvoyee] = useState(false);
  const [confirmerAnnulation, setConfirmerAnnulation] = useState(false);
  const [remise, setRemise] = useState(false); // panneau code / QR / motif avant « livrée »
  const [code, setCode] = useState("");
  const [motif, setMotif] = useState("");
  const [bloque, setBloque] = useState(codeBloque);
  const [scanOuvert, setScanOuvert] = useState(false);

  const colors = STATUT_COLOR[statut] ?? STATUT_COLOR.en_attente;
  const nextAction = NEXT_ACTION[statut];

  async function changerStatut(nouveau: string, preuve?: { code?: string; motifSansCode?: string }) {
    if (nouveau === statut) return;
    // Jamais « livrée » sans le code du client : on le demande d'abord.
    if (nouveau === "livree" && codeRequis && !preuve) { setRemise(true); return; }
    setLoading(true);
    setWhatsappUrl(null);
    setNotifEnvoyee(false);
    try {
      const res = await fetch(`/api/commandes/${commandeId}/statut`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statut: nouveau, ...preuve }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "code_bloque") { setBloque(true); setRemise(true); }
        if (data.code === "code_requis") setRemise(true);
        if (data.code === "code_incorrect") setCode("");
        throw new Error(data.error || "Erreur");
      }
      setStatut(nouveau);
      setRemise(false);
      if (data.envoyeAuto) {
        setNotifEnvoyee(true);
        toast.success(t("{0} · Client notifié WhatsApp ✅", STATUT_LABEL[nouveau]));
      } else if (data.whatsappUrl) {
        setWhatsappUrl(data.whatsappUrl);
        toast.success(t("Statut → {0}", STATUT_LABEL[nouveau]));
      } else {
        toast.success(t("Statut → {0}", STATUT_LABEL[nouveau]));
      }
      router.refresh();
    } catch (err: any) {
      toast.error(t(err.message));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {/* Badge statut actuel */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
        style={{ color: colors.text, backgroundColor: colors.bg, border: `1px solid ${colors.dot}30` }}>
        <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: colors.dot }} />
        {t(STATUT_LABEL[statut]) ?? t(statut)}
      </div>

      {/* Bouton action principale (prochaine étape) */}
      {!TERMINAL.has(statut) && nextAction && (
        <button
          onClick={() => changerStatut(nextAction.nextStatut)}
          disabled={loading}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all hover:scale-[1.02] disabled:opacity-50 shadow-sm"
          style={{ background: "linear-gradient(135deg, #F5A623, #d4880d)", color: "#080808" }}
        >
          {loading
            ? <Loader2 size={13} className="animate-spin" />
            : <nextAction.icon size={13} />}
          {t(nextAction.label)}
        </button>
      )}

      {/* Preuve de remise : code du client, son QR, ou motif après 5 codes faux */}
      {remise && !TERMINAL.has(statut) && (
        <div className="w-full rounded-xl border border-gray-200 p-3 space-y-2">
          {!bloque ? (
            <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); changerStatut("livree", { code }); }}>
              <label htmlFor="code-remise" className="w-full text-xs text-gray-600">{t("Code à 4 chiffres reçu par le client (ou scannez son QR)")}</label>
              <input id="code-remise" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="one-time-code" placeholder="• • • •"
                className="w-28 rounded-lg border border-gray-300 px-3 py-2 text-center font-mono text-lg tracking-[0.3em]" />
              <button type="submit" disabled={loading || code.length !== 4} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50" style={{ background: "#111", color: "#fff" }}>
                {loading ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}{t("Valider")}
              </button>
              <button type="button" onClick={() => setScanOuvert(true)} disabled={loading} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm border border-gray-300">
                <ScanLine size={13} />{t("Scanner le QR du client")}
              </button>
            </form>
          ) : (
            <form className="space-y-2" onSubmit={e => { e.preventDefault(); changerStatut("livree", { motifSansCode: motif }); }}>
              <label htmlFor="motif-remise" className="block text-xs text-gray-600">{t("Trop de codes incorrects. Vérifiez avec le client, puis indiquez pourquoi vous confirmez sans code (enregistré dans la chronologie).")}</label>
              <textarea id="motif-remise" value={motif} onChange={e => setMotif(e.target.value)} rows={2} maxLength={300} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" placeholder={t("Ex. : client joint par téléphone, colis remis en main propre")} />
              <button type="submit" disabled={loading || motif.trim().length < MOTIF_MIN} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50" style={{ background: "#111", color: "#fff" }}>
                {loading ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}{t("Confirmer la livraison sans code")}
              </button>
            </form>
          )}
          <button type="button" onClick={() => setRemise(false)} className="text-xs text-gray-500">{t("Fermer")}</button>
          <BarcodeCaptureModal open={scanOuvert} onClose={() => setScanOuvert(false)}
            titre="Scanner le QR du client" aide="Visez le QR affiché sur la page de suivi du client : la livraison est confirmée dès qu'il est reconnu."
            accepter={texte => lireQrCode(texte, numero) != null}
            onDetect={texte => { const lu = lireQrCode(texte, numero); if (lu) { setCode(lu); changerStatut("livree", { code: lu }); } }} />
        </div>
      )}

      {/* Le marchand livre lui-même par défaut : en livraison sans livreur, l'écran de course est proposé tout de suite. */}
      {statut === "expediee" && lienJeLivre && (
        <a href={lienJeLivre} target="_blank" rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold shadow-sm" style={{ background: "#111", color: "#fff" }}>
          <Bike size={14} />{t("Je livre moi-même")}
        </a>
      )}

      {/* Bouton annuler */}
      {ANNULABLE.has(statut) && confirmerAnnulation && (
        <span className="text-xs text-red-500">
          {payeeEnLigne ? t("Le client sera remboursé et la vente reprise sur ton portefeuille.") : t("Le stock sera remis en vente.")}
        </span>
      )}
      {ANNULABLE.has(statut) && (
        <button
          onClick={() => (confirmerAnnulation ? (setConfirmerAnnulation(false), changerStatut("annulee")) : setConfirmerAnnulation(true))}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all hover:bg-red-50 disabled:opacity-40"
          style={{ border: "1px solid rgba(248,113,113,0.35)", color: "#f87171" }}
        >
          <XCircle size={12} />{" "}{confirmerAnnulation ? t("Confirmer l'annulation") : t("Annuler")}
        </button>
      )}

      {/* Notification WhatsApp fallback */}
      {notifEnvoyee && (
        <div className="flex items-center gap-1.5 text-xs text-green-600 bg-green-50 border border-green-200 px-3 py-2 rounded-xl">
          <CheckCircle2 size={13} />{" "}{t("Client notifié WhatsApp")}
        </div>
      )}
      {whatsappUrl && !notifEnvoyee && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white transition-all hover:opacity-90 shadow-sm"
          style={{ background: "#25D366", boxShadow: "0 2px 10px rgba(37,211,102,0.35)" }}
          onClick={() => setWhatsappUrl(null)}
        >
          <MessageCircle size={14} />
          {t("Notifier le client")}
        </a>
      )}
    </div>
  );
}
