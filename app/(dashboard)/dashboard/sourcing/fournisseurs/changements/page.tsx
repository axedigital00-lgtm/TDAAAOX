"use client";
// Changements de coût fournisseur : les nouveaux prix proposés par la synchro attendent
// ici l'accord du marchand (un par un ou tout d'un coup), avec l'historique des changements.
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, X } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { Bouton, Carte, Chargement, Entete, Erreur, EtatVide, Page, Pastille, envoyer, pourcent, useApi } from "@/components/dashboard/sourcing/ui";
import { dateCourte } from "@/components/dashboard/sourcing/fournisseurs/fiche/commun";

interface Changement {
  id: string; fournisseurId: string; produitId: string; source: string; statut: string; createdAt: string;
  ancienCout: number | null; nouveauCout: number; ancienStock: number | null; nouveauStock: number | null;
  prixActuel: number; prixPropose: number; prixComparePropose: number | null; marge: number;
  produit: { nom: string; prix: number; actif: boolean; pauseFournisseur: string | null }; fournisseur: { nom: string };
}

const STATUTS: Record<string, [string, "positif" | "neutre" | "accent" | "info"]> = {
  applique: ["Appliqué", "positif"], ignore: ["Ignoré", "neutre"], remplace: ["Remplacé", "neutre"], info: ["Information", "info"], en_attente: ["En attente", "accent"],
};
const SOURCES: Record<string, string> = { cj: "CJdropshipping", flux: "Flux CSV", fichier: "Fichier" };
const nb = (n: number | null, loc?: string) => (n === null ? "—" : n.toLocaleString(loc, { maximumFractionDigits: 2 }));

function Changements() {
  const t = useT();
  const fournisseurId = useSearchParams().get("fournisseurId");
  const { data, erreur, recharger } = useApi<{ enAttente: Changement[]; historique: Changement[] }>(`/api/fournisseurs/changements${fournisseurId ? `?fournisseurId=${fournisseurId}` : ""}`);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const traiter = async (action: "appliquer" | "ignorer", ids: string[] | "tous", cle: string) => {
    setEnCours(cle); setMessage(null);
    try {
      const r = await envoyer(`/api/fournisseurs/changements`, "POST", { action, ids: ids === "tous" && data ? data.enAttente.map((c) => c.id) : ids });
      setMessage({ ok: true, texte: action === "appliquer" ? t("{0} prix appliqué(s).", r.appliques) + (r.remisEnVente ? " " + t("{0} produit(s) remis en vente.", r.remisEnVente) : "") : t("{0} changement(s) ignoré(s).", r.ignores) });
      await recharger();
    } catch (e) { setMessage({ ok: false, texte: (e as Error).message }); }
    finally { setEnCours(null); }
  };

  return (
    <Page>
      <Entete badge="AXSO SOURCING" titre="Changements de prix fournisseurs"
        sousTitre="Quand le coût d'un produit change chez votre fournisseur, le nouveau prix de vente vous est proposé ici. Rien ne change sans votre accord (sauf si vous avez activé le prix automatique du fournisseur)."
        actions={<Bouton variante="secondaire" href="/dashboard/sourcing/fournisseurs"><ArrowLeft size={13} />{t("Fournisseurs")}</Bouton>} />
      {message && (message.ok ? <div className="rounded-2xl p-3 border bg-[#ECFDF5] border-[#BBF7D0] text-[13px] text-[#15803D]">{message.texte}</div> : <Erreur message={message.texte} />)}
      {erreur && <Erreur message={erreur} />}
      {!data ? !erreur && <Chargement /> : (
        <>
          {!data.enAttente.length ? (
            <EtatVide titre="Aucun nouveau prix en attente" texte="Les changements de coût lus chez vos fournisseurs (CJdropshipping, flux CSV, fichier importé) apparaîtront ici." />
          ) : (
            <Carte titre={t("{0} nouveau(x) prix à valider", data.enAttente.length)} actions={
              <div className="flex gap-2">
                <Bouton petit variante="secondaire" charge={enCours === "tous-ignorer"} onClick={() => traiter("ignorer", "tous", "tous-ignorer")}>{t("Tout ignorer")}</Bouton>
                <Bouton petit charge={enCours === "tous"} onClick={() => traiter("appliquer", "tous", "tous")}><Check size={12} />{t("Tout appliquer")}</Bouton>
              </div>}>
              <div className="divide-y divide-[#F0F0F0]">
                {data.enAttente.map((c) => {
                  const hausse = c.ancienCout !== null && c.nouveauCout > c.ancienCout;
                  return (
                    <div key={c.id} className="py-3 first:pt-0 flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link href={`/dashboard/produits/${c.produitId}`} className="text-[13px] font-bold text-[#111111] hover:underline">{c.produit.nom}</Link>
                          <Link href={`/dashboard/sourcing/fournisseurs/${c.fournisseurId}`} className="text-[11px] text-[#666666] hover:underline">{c.fournisseur.nom}</Link>
                          {c.produit.pauseFournisseur && <Pastille ton="attention">{t(c.produit.pauseFournisseur === "marge" ? "En pause : marge trop faible" : "En pause : rupture")}</Pastille>}
                        </div>
                        <p className="text-[12px] text-[#111111] mt-1">
                          {t("Coût")} {nb(c.ancienCout, t.loc)} → <b style={{ color: hausse ? "#B91C1C" : "#15803D" }}>{nb(c.nouveauCout, t.loc)}</b>
                          {" · "}{t("marge au prix actuel ({0}) : {1}", nb(c.prixActuel, t.loc), pourcent(c.marge))}
                        </p>
                        <p className="text-[12px] text-[#666666] mt-0.5">
                          {t("Prix proposé")} <b className="text-[#111111]">{nb(c.prixPropose, t.loc)}</b>{c.prixComparePropose !== null && <> · {t("barré")} {nb(c.prixComparePropose, t.loc)}</>}
                          {" · "}{SOURCES[c.source] ?? c.source} · {dateCourte(c.createdAt, t.loc)}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Bouton petit variante="secondaire" charge={enCours === `i-${c.id}`} onClick={() => traiter("ignorer", [c.id], `i-${c.id}`)}><X size={12} />{t("Ignorer")}</Bouton>
                        <Bouton petit charge={enCours === c.id} onClick={() => traiter("appliquer", [c.id], c.id)}><Check size={12} />{t("Appliquer le nouveau prix")}</Bouton>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Carte>
          )}

          {data.historique.length > 0 && (
            <Carte titre="Historique" aide="Les 50 derniers changements de coût ou de stock lus chez vos fournisseurs.">
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead><tr className="text-left text-[#666666]">{["Date", "Produit", "Fournisseur", "Coût", "Stock", "Prix", "Statut"].map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{t(h)}</th>)}</tr></thead>
                  <tbody className="divide-y divide-[#F0F0F0]">
                    {data.historique.map((c) => {
                      const [libelle, ton] = STATUTS[c.statut] ?? [c.statut, "neutre"];
                      return (
                        <tr key={c.id}>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{dateCourte(c.createdAt, t.loc)}</td>
                          <td className="py-1.5 pr-3">{c.produit.nom}</td>
                          <td className="py-1.5 pr-3">{c.fournisseur.nom}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{nb(c.ancienCout, t.loc)} → {nb(c.nouveauCout, t.loc)}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{c.ancienStock ?? "—"} → {c.nouveauStock ?? "—"}</td>
                          <td className="py-1.5 pr-3 whitespace-nowrap">{nb(c.prixActuel, t.loc)}{c.statut === "applique" && <> → {nb(c.prixPropose, t.loc)}</>}</td>
                          <td className="py-1.5 pr-3"><Pastille ton={ton}>{t(libelle)}</Pastille></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Carte>
          )}
        </>
      )}
    </Page>
  );
}

export default function PageChangements() {
  return <Suspense fallback={<Chargement />}><Changements /></Suspense>;
}
