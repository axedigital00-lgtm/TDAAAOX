"use client";
// Mini-formulaire posé par Stella (outil poser_questions_fiche, lib/axia/formulaire.ts),
// affiché sous sa réponse. Pensé téléphone : champs pleine largeur, cases en pastilles à toucher.
import { useState } from "react";
import { Send } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { reponsesEnMessage, type FormulaireFiche } from "@/lib/axia/formulaire";

export function FormulaireStella({ formulaire, onEnvoyer }: { formulaire: FormulaireFiche; onEnvoyer: (message: string) => void }) {
  const tr = useT();
  const [rep, setRep] = useState<Record<string, string | string[]>>(() =>
    Object.fromEntries(formulaire.questions.map((q) => [q.id, q.type === "cases" ? ((q.valeur as string[]) ?? []) : String(q.valeur ?? "")])));
  const manque = formulaire.questions.some((q) => q.requis && !String(rep[q.id] ?? "").trim() && !(Array.isArray(rep[q.id]) && rep[q.id].length));
  const basculer = (id: string, v: string) => setRep((r) => {
    const l = (r[id] as string[]) ?? [];
    return { ...r, [id]: l.includes(v) ? l.filter((x) => x !== v) : [...l, v] };
  });

  let groupe: string | undefined;
  return (
    <form className="axd-card axd-card--pad" style={{ padding: 14, display: "grid", gap: 12 }}
      onSubmit={(e) => { e.preventDefault(); if (!manque) onEnvoyer(reponsesEnMessage(formulaire, rep)); }}>
      {formulaire.titre && <strong style={{ color: "var(--color-text-strong)" }}>{formulaire.titre}</strong>}
      {formulaire.questions.map((q) => {
        const entete = q.groupe && q.groupe !== groupe ? q.groupe : null;
        groupe = q.groupe;
        return (
          <div key={q.id} style={{ display: "grid", gap: 6 }}>
            {entete && <span className="axd-muted" style={{ fontSize: 12, fontWeight: 600, marginTop: 4 }}>{entete}</span>}
            <label htmlFor={`fs-${q.id}`} className="axd-field__label" style={{ margin: 0 }}>{q.libelle}{q.requis && " *"}</label>
            {q.type === "texte" || q.type === "nombre" ? (
              <input id={`fs-${q.id}`} className="axd-input" style={{ width: "100%", minHeight: 44 }}
                type={q.type === "nombre" ? "number" : "text"} inputMode={q.type === "nombre" ? "decimal" : undefined} min={q.type === "nombre" ? 0 : undefined}
                value={rep[q.id] as string} onChange={(e) => setRep((r) => ({ ...r, [q.id]: e.target.value }))} required={q.requis} />
            ) : (
              <div id={`fs-${q.id}`} role="group" aria-label={q.libelle} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {q.options!.map((o) => {
                  const coche = q.type === "cases" ? (rep[q.id] as string[]).includes(o) : rep[q.id] === o;
                  return (
                    <button key={o} type="button" className="axd-chip" aria-pressed={coche} style={{ minHeight: 40 }}
                      onClick={() => (q.type === "cases" ? basculer(q.id, o) : setRep((r) => ({ ...r, [q.id]: coche ? "" : o })))}>
                      {o}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      <button type="submit" disabled={manque} className="axd-btn axd-btn--primary" style={{ minHeight: 44, width: "100%", justifyContent: "center" }}>
        <Send size={14} /> {tr("Envoyer mes réponses")}
      </button>
    </form>
  );
}
