"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import type { BlockNode } from "@/lib/theme-config";
import { updateNodeConfig } from "@/lib/block-tree";
import { DIAPORAMA_DEFAUT, VITESSES, diaposParDefaut, type Diapo, type Diaporama } from "@/lib/diaporama";
import { MediaUpload } from "@/components/ui/MediaUpload";
import { useT } from "@/components/I18nProvider";
import { ChampLien } from "../canvas/BlockStylePanel";

type SetTree = (u: (t: BlockNode[]) => BlockNode[]) => void;
const INPUT = "w-full h-9 px-2.5 text-[14px] rounded-lg border border-[#E0E0E0] bg-white text-[#111111] outline-none focus:border-[#F5A623]";
const MAX_DIAPOS = 8;

// Bannière en diaporama (lib/diaporama.ts) : réglages de la section, enregistrés
// dans section.config.diaporama. L'aperçu montre la 1re diapositive (son HTML est
// enregistré tel quel) ; le défilement se voit sur la boutique en ligne.
export function ReglagesDiaporama({ section, setTree, collections }: {
  section: BlockNode; setTree: SetTree; collections: { slug: string; nom: string; imageUrl?: string | null }[];
}) {
  const t = useT();
  const d: Diaporama = section.config?.diaporama ?? {};
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [chargement, setChargement] = useState(false);
  const maj = (patch: Partial<Diaporama>) => setTree((tr) => updateNodeConfig(tr, section.id, { diaporama: { ...d, ...patch } }));
  const diapos = d.diapos;
  const majDiapos = (liste: Diapo[]) => maj({ diapos: liste });
  const majDiapo = (id: string, patch: Partial<Diapo>) => diapos && majDiapos(diapos.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const deplacer = (i: number, sens: -1 | 1) => {
    if (!diapos) return;
    const liste = [...diapos];
    [liste[i], liste[i + sens]] = [liste[i + sens], liste[i]];
    majDiapos(liste);
  };
  const personnaliser = async () => {
    setChargement(true);
    try {
      const r = await fetch("/api/produits?actif=true&limit=50");
      const produits = r.ok ? ((await r.json()).produits ?? []) : [];
      majDiapos(diaposParDefaut(produits, collections));
    } finally { setChargement(false); }
  };
  const ajouter = () => {
    if (!diapos) return;
    const id = Math.random().toString(36).slice(2, 10);
    majDiapos([...diapos, { id, titre: t("Nouvelle diapositive"), bouton: t("Découvrir"), lien: "/produits" }]);
    setOuverte(id);
  };

  return (
    <div className="space-y-3">
      <p className="text-[13px] font-bold text-gray-500 uppercase tracking-wide">{t("Diaporama de la bannière")}</p>
      <Case label={t("Défilement automatique")} checked={d.auto ?? DIAPORAMA_DEFAUT.auto} onChange={(v) => maj({ auto: v })} />
      {(d.auto ?? DIAPORAMA_DEFAUT.auto) && (
        <label className="block">
          <span className="block text-[14px] font-semibold text-gray-600 mb-1.5">{t("Durée de chaque diapositive")}</span>
          <select value={d.vitesse ?? DIAPORAMA_DEFAUT.vitesse} onChange={(e) => maj({ vitesse: Number(e.target.value) })} className={INPUT}>
            {VITESSES.map((s) => <option key={s} value={s}>{t("{0} secondes", String(s))}</option>)}
          </select>
        </label>
      )}
      <Case label={t("Flèches précédent / suivant")} checked={d.fleches ?? DIAPORAMA_DEFAUT.fleches} onChange={(v) => maj({ fleches: v })} />
      <Case label={t("Points de navigation")} checked={d.points ?? DIAPORAMA_DEFAUT.points} onChange={(v) => maj({ points: v })} />

      <p className="text-[14px] font-semibold text-gray-600 pt-1">{t("Diapositives")}</p>
      {!diapos ? (
        <div className="space-y-2">
          <p className="text-[13px] text-gray-500">{t("Automatiques : ta bannière actuelle, puis 2 de tes produits phares (photo, nom et catégorie).")}</p>
          <button type="button" onClick={personnaliser} disabled={chargement}
            className="w-full h-9 rounded-lg border border-[#E0E0E0] text-[13.5px] font-medium hover:bg-[#F5F5F5] disabled:opacity-60">
            {chargement ? t("Chargement…") : t("Personnaliser les diapositives")}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {diapos.map((x, i) => (
            <div key={x.id} className="rounded-lg border border-gray-200">
              <div className="flex items-center gap-2 pl-2 pr-1 h-11">
                {x.image ? <img src={x.image} alt="" className="w-8 h-8 rounded object-cover flex-shrink-0" /> : <span className="w-8 h-8 rounded bg-gray-100 flex-shrink-0" />}
                <button type="button" onClick={() => setOuverte(ouverte === x.id ? null : x.id)} className="flex-1 min-w-0 flex items-center gap-1 text-left text-[13.5px]">
                  <span className="truncate">{x.origine ? t("Bannière du design") : x.titre || t("Diapositive {0}", String(i + 1))}</span>
                  {!x.origine && <ChevronDown size={14} className={`flex-shrink-0 text-gray-400 transition-transform ${ouverte === x.id ? "rotate-180" : ""}`} />}
                </button>
                <Icone label={t("Monter")} disabled={i === 0} onClick={() => deplacer(i, -1)}><ArrowUp size={14} /></Icone>
                <Icone label={t("Descendre")} disabled={i === diapos.length - 1} onClick={() => deplacer(i, 1)}><ArrowDown size={14} /></Icone>
                <Icone label={t("Supprimer")} disabled={x.origine || diapos.length < 2} onClick={() => majDiapos(diapos.filter((y) => y.id !== x.id))}><Trash2 size={14} /></Icone>
              </div>
              {x.origine && <p className="px-2.5 pb-2.5 text-[12.5px] text-gray-500">{t("Ses textes et son image se modifient directement dans l'aperçu.")}</p>}
              {!x.origine && ouverte === x.id && (
                <div className="px-2.5 pb-3 space-y-2.5 border-t border-gray-100 pt-2.5">
                  <Champ label={t("Image")}>
                    <input value={x.image ?? ""} onChange={(e) => majDiapo(x.id, { image: e.target.value })} placeholder="https://…" className={INPUT} />
                    <div className="mt-1.5"><MediaUpload type="image" onUrl={(url) => majDiapo(x.id, { image: url })} /></div>
                  </Champ>
                  <Champ label={t("Surtitre")}><input value={x.surtitre ?? ""} onChange={(e) => majDiapo(x.id, { surtitre: e.target.value })} className={INPUT} /></Champ>
                  <Champ label={t("Titre")}><input value={x.titre ?? ""} onChange={(e) => majDiapo(x.id, { titre: e.target.value })} className={INPUT} /></Champ>
                  <Champ label={t("Texte")}><textarea value={x.texte ?? ""} rows={3} onChange={(e) => majDiapo(x.id, { texte: e.target.value })} className={`${INPUT} h-auto py-2`} /></Champ>
                  <Champ label={t("Texte du bouton")}><input value={x.bouton ?? ""} onChange={(e) => majDiapo(x.id, { bouton: e.target.value })} className={INPUT} /></Champ>
                  <Champ label={t("Lien du bouton")}><ChampLien value={x.lien ?? ""} onChange={(v) => majDiapo(x.id, { lien: v })} collections={collections} /></Champ>
                </div>
              )}
            </div>
          ))}
          {diapos.length < MAX_DIAPOS && (
            <button type="button" onClick={ajouter} className="w-full h-9 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D8D8D8] text-[13.5px] font-medium text-[#555555] hover:border-[#F5A623] hover:text-[#111111]">
              <Plus size={15} />{t("Ajouter une diapositive")}
            </button>
          )}
          <button type="button" onClick={() => maj({ diapos: undefined })} className="text-[12.5px] text-gray-500 underline underline-offset-2 hover:text-gray-800">
            {t("Revenir aux diapositives automatiques")}
          </button>
        </div>
      )}
      <p className="text-[12.5px] text-gray-400">{t("L'aperçu montre la 1re diapositive ; le défilement se voit sur ta boutique en ligne.")}</p>
    </div>
  );
}

function Case({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2.5 text-[14px] cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-[#F5A623]" />
      {label}
    </label>
  );
}

function Champ({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="text-[13px] font-semibold text-gray-600 mb-1">{label}</p>{children}</div>;
}

function Icone({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="w-7 h-7 flex items-center justify-center rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}
