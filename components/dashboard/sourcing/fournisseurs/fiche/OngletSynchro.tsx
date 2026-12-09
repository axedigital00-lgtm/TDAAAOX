"use client";
// Onglet « Prix & stock auto » de la fiche fournisseur : source des coûts (CJdropshipping,
// flux CSV, fichier), règle de prix, interrupteurs, produits liés, import avec aperçu.
// Le prix de vente ne change jamais sans accord tant que « prix automatique » est éteint :
// les nouveaux prix attendent dans Fournisseurs › Changements de prix.
import { useEffect, useState } from "react";
import { Link2, Plus, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { Bouton, Carte, Champ, ChampNombre, Chargement, CLASSE_CHAMP, Erreur, Pastille, envoyer, pourcent, useApi } from "@/components/dashboard/sourcing/ui";
import { montant } from "@/components/dashboard/sourcing/fournisseurs/affichage";
import { dateCourte, type PropsOnglet } from "./commun";
import { prixDeVente, type Palier } from "@/lib/fournisseurs/regles";

interface Reglages {
  margeMode: "pourcentage" | "fixe"; margeAuto: number; margeFixe: number | null; paliersPrix: Palier[] | null;
  arrondiPrix: string | null; prixBarrePct: number | null; prixAuto: boolean; stockAuto: boolean;
  actionRupture: "masquer" | "stock0" | "prevenir"; margeMin: number; sourcePrix: "manuel" | "cj" | "flux";
  fluxUrl: string | null; deviseCout: string | null; cjConnecte: boolean; synchroLe: string | null; synchroErreur: string | null;
}
interface ProduitLie { id: string; nom: string; sku: string | null; prix: number; stock: number; actif: boolean; prixFournisseur: number | null; refFournisseur: string | null; stockFournisseur: number | null; pauseFournisseur: string | null }
interface Donnees { reglages: Reglages; produits: ProduitLie[]; autres: { id: string; nom: string }[]; devise: string; enAttente: number }
interface Apercu {
  devise: string; erreurs: string[]; erreursLecture: string[]; inconnues: string[];
  offres: { ref: string; cout: number; stock: number | null }[];
  lignes: { produitId: string; nom: string; ref: string; ancienCout: number | null; nouveauCout: number; stock: number | null; prixActuel: number; prixPropose: number; marge: number; statut: string | null; prixApplique: number | null; pause: string | null }[];
}
interface VarianteCJ { vid: string; sku: string; nom: string; cout: number; stock: number | null }

const EFFET: Record<string, string> = { en_attente: "Nouveau prix à valider", applique: "Prix appliqué (automatique)", info: "Coût enregistré" };

export function OngletSynchro({ fiche }: PropsOnglet) {
  const t = useT();
  const id = fiche.dossier.id;
  const { data, erreur, recharger } = useApi<Donnees>(`/api/fournisseurs/${id}/synchro`);
  const [r, setR] = useState<Reglages | null>(null);
  const [cle, setCle] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [recherche, setRecherche] = useState<{ produitId: string; variantes: VarianteCJ[] } | null>(null);
  const [ajout, setAjout] = useState({ produitId: "", ref: "" });

  useEffect(() => { if (data) { setR(data.reglages); setRefs(Object.fromEntries(data.produits.map((p) => [p.id, p.refFournisseur ?? ""]))); } }, [data]);

  if (!data || !r) return erreur ? <Erreur message={erreur} /> : <Chargement />;
  const devise = data.devise;
  const maj = (champs: Partial<Reglages>) => setR({ ...r, ...champs });

  const agir = async (cle: string, action: () => Promise<string | void>) => {
    setEnCours(cle); setMessage(null);
    try { const texte = await action(); if (texte) setMessage({ ok: true, texte }); await recharger(); }
    catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    finally { setEnCours(null); }
  };
  const enregistrer = () => agir("reglages", async () => {
    await envoyer(`/api/fournisseurs/${id}/synchro`, "PATCH", {
      margeMode: r.margeMode, margeAuto: r.margeAuto, margeFixe: r.margeFixe, paliersPrix: r.paliersPrix ?? [],
      arrondiPrix: r.arrondiPrix || null, prixBarrePct: r.prixBarrePct || null, prixAuto: r.prixAuto, stockAuto: r.stockAuto,
      actionRupture: r.actionRupture, margeMin: r.margeMin, sourcePrix: r.sourcePrix, fluxUrl: r.fluxUrl || null, deviseCout: r.deviseCout || null,
    });
    return t("Réglages enregistrés.");
  });
  const action = (corps: Record<string, unknown>) => envoyer(`/api/fournisseurs/${id}/synchro`, "POST", corps);
  const televerserFichier = (fichier: File) => agir("fichier", async () => {
    const form = new FormData();
    form.append("fichier", fichier);
    const res = await fetch(`/api/fournisseurs/${id}/synchro`, { method: "POST", body: form });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error ?? "Erreur");
    setApercu(d);
  });

  const reglesExemple = { margeMode: r.margeMode, margeAuto: r.margeAuto, margeFixe: r.margeFixe, paliers: r.paliersPrix ?? [], arrondiPrix: r.arrondiPrix || null, prixBarrePct: r.prixBarrePct || null };
  const exemple = prixDeVente(10000, reglesExemple);
  const paliers = r.paliersPrix ?? [];

  return (
    <div className="space-y-4">
      {message && (message.ok ? <div className="rounded-2xl p-3 border bg-[#ECFDF5] border-[#BBF7D0] text-[13px] text-[#15803D] whitespace-pre-line">{message.texte}</div> : <Erreur message={message.texte} />)}

      {data.enAttente > 0 && (
        <div className="rounded-2xl p-3 border bg-[#FFF7ED] border-[#FDE68A] text-[13px] text-[#B45309] flex items-center justify-between gap-3 flex-wrap">
          <span>{t("{0} nouveau(x) prix attendent votre accord.", data.enAttente)}</span>
          <Bouton petit href={`/dashboard/sourcing/fournisseurs/changements?fournisseurId=${id}`}>{t("Voir les changements")}</Bouton>
        </div>
      )}

      <Carte titre="Source des coûts et du stock" aide="D'où AXSO lit le prix d'achat et le stock de ce fournisseur. Relu automatiquement toutes les 6 heures environ."
        actions={r.sourcePrix !== "manuel" && <Bouton petit variante="secondaire" charge={enCours === "sync"} onClick={() => agir("sync", async () => {
          const b = await action({ action: "synchroniser" });
          return [t("{0} produit(s) relu(s).", b.produitsAnalyses), b.prixEnAttente ? t("{0} nouveau(x) prix à valider.", b.prixEnAttente) : "", b.prixAppliques ? t("{0} prix appliqué(s) automatiquement.", b.prixAppliques) : "", b.pauses ? t("{0} produit(s) mis en pause.", b.pauses) : "", ...b.erreurs].filter(Boolean).join("\n");
        })}><RefreshCw size={12} />{t("Synchroniser maintenant")}</Bouton>}>
        <div className="grid sm:grid-cols-3 gap-2 mb-3">
          {([["manuel", "Saisie manuelle / fichier", "Vous importez un fichier de prix quand vous le souhaitez."], ["cj", "CJdropshipping (API)", "Prix et stock réels lus avec votre clé API CJ."], ["flux", "Flux CSV (lien)", "Un lien vers un CSV ou Excel (ex. Google Sheets publié), relu à chaque synchro."]] as const).map(([v, l, a]) => (
            <label key={v} className={`rounded-xl border p-3 cursor-pointer ${r.sourcePrix === v ? "border-[#F5A623] bg-[#FFF7ED]" : "border-[#E8E8E8]"}`}>
              <span className="flex items-center gap-2 text-[13px] font-semibold text-[#111111]"><input type="radio" className="accent-[#F5A623]" checked={r.sourcePrix === v} onChange={() => maj({ sourcePrix: v })} />{t(l)}</span>
              <span className="block text-[11px] text-[#666666] mt-1 leading-snug">{t(a)}</span>
            </label>
          ))}
        </div>

        {r.sourcePrix === "cj" && (
          data.reglages.cjConnecte ? (
            <div className="flex items-center gap-2 flex-wrap text-[12px]">
              <Pastille ton="positif">{t("Compte CJ connecté")}</Pastille>
              <Bouton petit variante="discret" charge={enCours === "cj"} onClick={() => agir("cj", async () => { await envoyer(`/api/fournisseurs/${id}/synchro`, "PATCH", { cjCle: null }); return t("Compte CJ déconnecté."); })}>{t("Déconnecter")}</Bouton>
            </div>
          ) : (
            <div className="flex gap-2 flex-wrap items-end">
              <div className="flex-1 min-w-[240px]">
                <Champ label="Clé API CJdropshipping" aide="CJ › My CJ › Authorization › API › API Key. Elle est vérifiée auprès de CJ puis enregistrée chiffrée.">
                  <input type="password" autoComplete="off" value={cle} onChange={(e) => setCle(e.target.value)} className={CLASSE_CHAMP} placeholder="CJ1234567@api@…" />
                </Champ>
              </div>
              <Bouton charge={enCours === "cj"} disabled={cle.trim().length < 10} onClick={() => agir("cj", async () => {
                await envoyer(`/api/fournisseurs/${id}/synchro`, "PATCH", { cjCle: cle.trim(), sourcePrix: "cj" }); setCle(""); return t("Compte CJ connecté.");
              })}><Link2 size={13} />{t("Connecter")}</Bouton>
            </div>
          )
        )}

        {(r.sourcePrix === "flux" || r.sourcePrix === "manuel") && (
          <div className="grid sm:grid-cols-[1fr_160px] gap-3">
            {r.sourcePrix === "flux" ? (
              <Champ label="Lien du flux (https)" aide="Colonnes attendues : SKU (ou Référence), Prix (ou Coût), Stock (facultatif).">
                <div className="flex gap-2">
                  <input value={r.fluxUrl ?? ""} onChange={(e) => maj({ fluxUrl: e.target.value })} className={CLASSE_CHAMP} placeholder="https://docs.google.com/…/pub?output=csv" />
                  <Bouton variante="secondaire" charge={enCours === "flux"} disabled={!r.fluxUrl} onClick={() => agir("flux", async () => setApercu(await action({ action: "apercu_flux", url: r.fluxUrl })))}>{t("Aperçu")}</Bouton>
                </div>
              </Champ>
            ) : <div />}
            <Champ label="Devise des coûts">
              <select value={r.deviseCout ?? ""} onChange={(e) => maj({ deviseCout: e.target.value || null })} className={CLASSE_CHAMP}>
                <option value="">{t("{0} (boutique)", devise)}</option>
                {["USD", "EUR", "CNY", "XAF", "XOF", "NGN", "GHS", "KES", "MAD"].filter((d) => d !== devise).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </Champ>
          </div>
        )}
        {r.sourcePrix === "cj" && <p className="text-[11px] text-[#AAAAAA] mt-2">{t("Les prix CJ sont en USD, convertis au taux du jour dans la devise de la boutique ({0}).", devise)}</p>}
        {data.reglages.synchroLe && <p className="text-[11px] text-[#666666] mt-2">{t("Dernière synchro : {0}", dateCourte(data.reglages.synchroLe, t.loc))}{data.reglages.synchroErreur && <span className="text-[#B91C1C]"> · {data.reglages.synchroErreur}</span>}</p>}
      </Carte>

      <div className="grid lg:grid-cols-2 gap-4">
        <Carte titre="Règle de prix" aide="Prix de vente calculé depuis le coût d'achat (dans la devise de la boutique).">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Champ label="Type de marge">
                <select value={r.margeMode} onChange={(e) => maj({ margeMode: e.target.value as Reglages["margeMode"] })} className={CLASSE_CHAMP}>
                  <option value="pourcentage">{t("Pourcentage du coût")}</option>
                  <option value="fixe">{t("Montant fixe")}</option>
                </select>
              </Champ>
              {r.margeMode === "pourcentage"
                ? <ChampNombre label="Majoration" suffixe="%" valeur={Math.round(r.margeAuto * 1000) / 10} onChange={(v) => maj({ margeAuto: Math.min(1000, v ?? 0) / 100 })} />
                : <ChampNombre label="Montant ajouté" suffixe={devise} valeur={r.margeFixe ?? undefined} onChange={(v) => maj({ margeFixe: v ?? null })} />}
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#666666] uppercase tracking-wide">{t("Paliers selon le coût (facultatif)")}</p>
              {paliers.map((p, i) => (
                <div key={i} className="flex items-center gap-2 mt-1.5 text-[12px]">
                  <span className="whitespace-nowrap text-[#666666]">{t("Coût ≤")}</span>
                  <input type="number" min={0} value={p.jusqua} onChange={(e) => maj({ paliersPrix: paliers.map((x, j) => (j === i ? { ...x, jusqua: Number(e.target.value) } : x)) })} className={`${CLASSE_CHAMP} !w-28`} />
                  <select value={p.mode} onChange={(e) => maj({ paliersPrix: paliers.map((x, j) => (j === i ? { ...x, mode: e.target.value as Palier["mode"] } : x)) })} className={`${CLASSE_CHAMP} !w-24`}>
                    <option value="pourcentage">+ %</option><option value="fixe">+ {devise}</option>
                  </select>
                  <input type="number" min={0} value={p.mode === "pourcentage" ? Math.round(p.valeur * 1000) / 10 : p.valeur}
                    onChange={(e) => maj({ paliersPrix: paliers.map((x, j) => (j === i ? { ...x, valeur: p.mode === "pourcentage" ? Number(e.target.value) / 100 : Number(e.target.value) } : x)) })} className={`${CLASSE_CHAMP} !w-24`} />
                  <button type="button" aria-label={t("Retirer")} onClick={() => maj({ paliersPrix: paliers.filter((_, j) => j !== i) })} className="text-[#AAAAAA] hover:text-[#B91C1C]"><Trash2 size={14} /></button>
                </div>
              ))}
              <button type="button" className="mt-1.5 text-[12px] font-semibold text-[#B45309] inline-flex items-center gap-1" onClick={() => maj({ paliersPrix: [...paliers, { jusqua: 10000, mode: "pourcentage", valeur: 0.5 }] })}><Plus size={12} />{t("Ajouter un palier")}</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Champ label="Terminaison du prix" aide="Ex. 900 → 12 900 ; vide = arrondi à l'unité.">
                <input inputMode="numeric" value={r.arrondiPrix ?? ""} onChange={(e) => maj({ arrondiPrix: e.target.value.replace(/\D/g, "").slice(0, 6) || null })} className={CLASSE_CHAMP} placeholder="900" />
              </Champ>
              <ChampNombre label="Prix barré automatique" suffixe="%" aide="Au-dessus du prix ; vide = aucun." valeur={r.prixBarrePct ? Math.round(r.prixBarrePct * 1000) / 10 : undefined} onChange={(v) => maj({ prixBarrePct: v ? v / 100 : null })} />
            </div>
            <p className="text-[12px] text-[#111111] bg-[#F5F5F5] rounded-xl px-3 py-2">
              {t("Exemple : coût {0} → prix {1}", montant(10000, devise, t.loc), montant(exemple.prix, devise, t.loc))}{exemple.prixCompare !== null && <> · {t("barré {0}", montant(exemple.prixCompare, devise, t.loc))}</>}
            </p>
          </div>
        </Carte>

        <Carte titre="Automatismes">
          <div className="space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={r.prixAuto} onChange={(e) => maj({ prixAuto: e.target.checked })} className="mt-0.5 w-4 h-4 accent-[#F5A623]" />
              <span><span className="text-[13px] font-semibold text-[#111111]">{t("Prix automatique")}</span>
                <span className="block text-[11px] text-[#666666] leading-snug">{t("Activé : le prix de vente suit le coût selon la règle, sans vous demander. Désactivé (conseillé) : chaque nouveau prix attend votre accord. Les prix fixés dans AXSO Sourcing ne changent jamais seuls.")}</span></span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={r.stockAuto} onChange={(e) => maj({ stockAuto: e.target.checked })} className="mt-0.5 w-4 h-4 accent-[#F5A623]" />
              <span><span className="text-[13px] font-semibold text-[#111111]">{t("Stock automatique")}</span>
                <span className="block text-[11px] text-[#666666] leading-snug">{t("Le stock de vos produits suit celui du fournisseur.")}</span></span>
            </label>
            <Champ label="En cas de rupture chez le fournisseur">
              <select value={r.actionRupture} onChange={(e) => maj({ actionRupture: e.target.value as Reglages["actionRupture"] })} className={CLASSE_CHAMP}>
                <option value="stock0">{t("Mettre le stock à 0")}</option>
                <option value="masquer">{t("Masquer le produit (remis en vente au retour du stock)")}</option>
                <option value="prevenir">{t("Me prévenir seulement")}</option>
              </select>
            </Champ>
            <ChampNombre label="Marge minimum" suffixe="%" aide="Part du prix de vente. En dessous, le produit est mis en pause et vous êtes prévenu : jamais de vente à perte."
              valeur={Math.round(r.margeMin * 1000) / 10} onChange={(v) => maj({ margeMin: Math.min(95, v ?? 0) / 100 })} />
          </div>
        </Carte>
      </div>
      <div className="flex justify-end"><Bouton charge={enCours === "reglages"} onClick={enregistrer}>{t("Enregistrer les réglages")}</Bouton></div>

      <Carte titre="Produits liés" aide={r.sourcePrix === "cj" ? "Pour chaque produit, la variante CJ (vid) à suivre : cherchez-la par lien produit CJ ou SKU." : "Référence du produit chez le fournisseur (colonne SKU du fichier). Vide = SKU du produit."}>
        {!data.produits.length && <p className="text-[12px] text-[#666666]">{t("Aucun produit lié à ce fournisseur.")}</p>}
        <div className="divide-y divide-[#F0F0F0]">
          {data.produits.map((p) => (
            <div key={p.id} className="py-2.5 first:pt-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-semibold text-[#111111] min-w-0 flex-1">{p.nom}</span>
                {p.pauseFournisseur && <Pastille ton="attention">{t(p.pauseFournisseur === "marge" ? "En pause : marge trop faible" : "En pause : rupture")}</Pastille>}
                {!p.actif && !p.pauseFournisseur && <Pastille>{t("Inactif")}</Pastille>}
                <span className="text-[11px] text-[#666666]">{t("Coût")} {montant(p.prixFournisseur, devise, t.loc)} · {t("Prix")} {montant(p.prix, devise, t.loc)} · {t("Stock fournisseur")} {p.stockFournisseur ?? "—"}</span>
              </div>
              <div className="flex gap-2 mt-1.5 flex-wrap">
                <input value={refs[p.id] ?? ""} onChange={(e) => setRefs({ ...refs, [p.id]: e.target.value })} className={`${CLASSE_CHAMP} !w-auto flex-1 min-w-[180px]`} placeholder={r.sourcePrix === "cj" ? t("vid CJ, SKU ou lien produit CJ") : p.sku ?? t("Référence fournisseur")} />
                {r.sourcePrix === "cj" && data.reglages.cjConnecte && (
                  <Bouton petit variante="secondaire" charge={enCours === `cj-${p.id}`} disabled={(refs[p.id] ?? "").trim().length < 3} onClick={() => agir(`cj-${p.id}`, async () => {
                    const d = await action({ action: "chercher_cj", saisie: refs[p.id] });
                    if (!d.variantes.length) throw new Error(t("Aucune variante trouvée chez CJ pour cette saisie."));
                    setRecherche({ produitId: p.id, variantes: d.variantes });
                  })}><Search size={12} />{t("Chercher chez CJ")}</Bouton>
                )}
                <Bouton petit charge={enCours === `ref-${p.id}`} onClick={() => agir(`ref-${p.id}`, async () => { await action({ action: "lier", produitId: p.id, ref: refs[p.id] }); return t("Référence enregistrée."); })}>{t("Enregistrer")}</Bouton>
                <Bouton petit variante="discret" onClick={() => agir(`del-${p.id}`, async () => { await action({ action: "delier", produitId: p.id }); })}>{t("Délier")}</Bouton>
              </div>
              {recherche?.produitId === p.id && (
                <div className="mt-2 rounded-xl border border-[#E8E8E8] divide-y divide-[#F0F0F0]">
                  {recherche.variantes.map((v) => (
                    <button key={v.vid} type="button" className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#FFF7ED] flex justify-between gap-2"
                      onClick={() => { setRefs({ ...refs, [p.id]: v.vid }); setRecherche(null); }}>
                      <span>{v.nom} <span className="text-[#AAAAAA]">· {v.sku}</span></span>
                      <span className="whitespace-nowrap">{v.cout} USD · {t("stock")} {v.stock ?? "—"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        {data.autres.length > 0 && (
          <div className="flex gap-2 flex-wrap mt-3 pt-3 border-t border-[#F0F0F0]">
            <select value={ajout.produitId} onChange={(e) => setAjout({ ...ajout, produitId: e.target.value })} className={`${CLASSE_CHAMP} !w-auto flex-1 min-w-[180px]`}>
              <option value="">{t("Lier un produit du catalogue…")}</option>
              {data.autres.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
            <input value={ajout.ref} onChange={(e) => setAjout({ ...ajout, ref: e.target.value })} className={`${CLASSE_CHAMP} !w-auto min-w-[160px]`} placeholder={t("Référence (facultatif)")} />
            <Bouton petit disabled={!ajout.produitId} onClick={() => agir("lier", async () => { await action({ action: "lier", ...ajout }); setAjout({ produitId: "", ref: "" }); })}><Plus size={12} />{t("Lier")}</Bouton>
          </div>
        )}
      </Carte>

      <Carte titre="Importer un fichier de prix" aide="Excel (.xlsx) ou CSV avec les colonnes SKU (ou Référence), Prix (ou Coût) et Stock (facultatif). Aperçu avant toute modification.">
        <label className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-bold bg-white border border-[#E8E8E8] hover:border-[#F5A623] cursor-pointer">
          <Upload size={13} />{enCours === "fichier" ? t("Lecture…") : t("Choisir un fichier")}
          <input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) televerserFichier(f); e.target.value = ""; }} />
        </label>
        {apercu && (
          <div className="mt-3 space-y-2">
            {[...apercu.erreursLecture, ...apercu.erreurs].map((e) => <p key={e} className="text-[11px] text-[#B45309]">{e}</p>)}
            {apercu.inconnues.length > 0 && <p className="text-[11px] text-[#666666]">{t("Références sans produit lié : {0}", apercu.inconnues.slice(0, 15).join(", "))}{apercu.inconnues.length > 15 ? "…" : ""}</p>}
            {!apercu.lignes.length ? <p className="text-[12px] text-[#666666]">{t("Aucun produit lié ne correspond à ce fichier.")}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead><tr className="text-left text-[#666666]">{["Produit", "Coût", "Stock", "Prix actuel", "Marge", "Prix proposé", "Effet"].map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{t(h)}</th>)}</tr></thead>
                  <tbody className="divide-y divide-[#F0F0F0]">
                    {apercu.lignes.map((l) => (
                      <tr key={l.produitId}>
                        <td className="py-1.5 pr-3">{l.nom}</td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">{montant(l.ancienCout, apercu.devise, t.loc)} → <b>{montant(l.nouveauCout, apercu.devise, t.loc)}</b></td>
                        <td className="py-1.5 pr-3">{l.stock ?? "—"}</td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">{montant(l.prixActuel, apercu.devise, t.loc)}</td>
                        <td className="py-1.5 pr-3" style={{ color: l.marge < r.margeMin ? "#B91C1C" : undefined }}>{pourcent(l.marge)}</td>
                        <td className="py-1.5 pr-3 whitespace-nowrap">{montant(l.prixPropose, apercu.devise, t.loc)}</td>
                        <td className="py-1.5 pr-3">{l.pause ? t(l.pause === "marge" ? "Mise en pause (marge)" : "Masqué (rupture)") : t(EFFET[l.statut ?? ""] ?? "Aucun changement")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex gap-2">
              {apercu.lignes.length > 0 && <Bouton charge={enCours === "importer"} onClick={() => agir("importer", async () => {
                const b = await action({ action: "importer", offres: apercu.offres });
                setApercu(null);
                return [t("{0} produit(s) traité(s).", b.analyses), b.enAttente ? t("{0} nouveau(x) prix à valider.", b.enAttente) : "", b.appliques ? t("{0} prix appliqué(s) automatiquement.", b.appliques) : "", b.pauses ? t("{0} produit(s) mis en pause.", b.pauses) : ""].filter(Boolean).join("\n");
              })}>{t("Appliquer")}</Bouton>}
              <Bouton variante="secondaire" onClick={() => setApercu(null)}>{t("Annuler")}</Bouton>
            </div>
          </div>
        )}
      </Carte>
    </div>
  );
}
