// Mini-formulaire de Stella (outil poser_questions_fiche) : les questions qu'elle ne peut pas
// deviner (prix, stock, tailles disponibles…) posées en une seule fois. Le résultat de l'outil
// porte le formulaire sur sa première ligne ; la conversation (AxiaHomeClient, AxiaBulle) l'affiche
// sous la réponse, et les réponses du marchand repartent à Stella comme un message.

export type QuestionFiche = {
  id: string;
  libelle: string;
  type: "texte" | "nombre" | "choix" | "cases";
  options?: string[];
  /** Pré-rempli par Stella : texte/nombre, valeur choisie, ou valeurs cochées. */
  valeur?: string | number | string[];
  requis?: boolean;
  /** Produit concerné, pour regrouper les questions de plusieurs fiches. */
  groupe?: string;
};
export type FormulaireFiche = { titre?: string; questions: QuestionFiche[] };

const MARQUE = "FORMULAIRE:";
const TYPES = ["texte", "nombre", "choix", "cases"] as const;
const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** Formulaire nettoyé (types connus, tailles bornées), ou null s'il n'a aucune question. */
export function nettoyerFormulaire(brut: any): FormulaireFiche | null {
  const questions: QuestionFiche[] = (Array.isArray(brut?.questions) ? brut.questions : []).slice(0, 20).flatMap((q: any, i: number) => {
    const libelle = txt(q?.libelle, 120);
    if (!libelle) return [];
    const type = TYPES.includes(q?.type) ? q.type : "texte";
    const options = Array.isArray(q?.options) ? [...new Set(q.options.map((o: unknown) => txt(o, 40)).filter(Boolean))].slice(0, 30) as string[] : undefined;
    if ((type === "choix" || type === "cases") && !options?.length) return [];
    const valeur = type === "cases"
      ? (Array.isArray(q?.valeur) ? q.valeur.map((v: unknown) => txt(v, 40)).filter((v: string) => options!.includes(v)) : [])
      : q?.valeur == null ? undefined : txt(q.valeur, 200);
    return [{ id: txt(q?.id, 40) || `q${i + 1}`, libelle, type, ...(options && { options }), ...(valeur !== undefined && { valeur }), requis: !!q?.requis, ...(q?.groupe && { groupe: txt(q.groupe, 80) }) }];
  });
  return questions.length ? { titre: txt(brut?.titre, 80) || undefined, questions } : null;
}

export const resultatFormulaire = (f: FormulaireFiche) => `${MARQUE}${JSON.stringify(f)}\nLe mini-formulaire s'affiche sous ton message. Écris seulement une phrase courte (ce que tu as compris des photos et ce qu'il reste à préciser), sans répéter les questions, puis ATTENDS ses réponses : n'appelle aucun autre outil et ne crée rien maintenant.`;

/** Formulaire porté par les résultats d'outils d'une réponse (le dernier), sinon null. */
export function formulaireDansActions(actions: string[] | undefined): FormulaireFiche | null {
  for (const a of [...(actions ?? [])].reverse()) {
    if (!a.startsWith(MARQUE)) continue;
    try { return nettoyerFormulaire(JSON.parse(a.slice(MARQUE.length).split("\n")[0])); } catch { return null; }
  }
  return null;
}

export const estFormulaire = (a: string) => a.startsWith(MARQUE);

/** Réponses du marchand mises en message pour Stella (une ligne par question, groupées par produit). */
export function reponsesEnMessage(f: FormulaireFiche, rep: Record<string, string | string[]>): string {
  const lignes = [`Mes réponses${f.titre ? ` (${f.titre})` : ""} :`];
  let groupe: string | undefined;
  for (const q of f.questions) {
    if (q.groupe && q.groupe !== groupe) lignes.push(`\n${q.groupe}`);
    groupe = q.groupe;
    const v = rep[q.id];
    const texte = Array.isArray(v) ? v.join(", ") : String(v ?? "").trim();
    lignes.push(`- ${q.libelle} : ${texte || "non renseigné"}`);
  }
  return lignes.join("\n");
}
