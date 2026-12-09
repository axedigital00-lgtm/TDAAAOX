// Texte enrichi léger des fiches produit (description, sections de contenu) : un
// petit sous-ensemble de Markdown, rendu en éléments React — jamais de HTML
// injecté, donc rien d'exécutable même si le texte vient d'ailleurs (Stella, import).
// Pris en charge : « # », « ## », « ### » titres ; lignes « - », « • », « * », « ✓ »
// en puces ; « 1. » listes numérotées ; **gras** ; *italique* ; [texte](https://…) ;
// ligne vide = nouveau paragraphe, retour à la ligne conservé.
import React from "react";

export type Alignement = "gauche" | "centre" | "droite";
const ALIGN: Record<Alignement, string> = { gauche: "text-left", centre: "text-center", droite: "text-right" };
export const classeAlignement = (a?: string) => ALIGN[a as Alignement] ?? ALIGN.gauche;

/** Lien autorisé (http(s), chemin du site, ancre, mail, téléphone) ; sinon "" — jamais de javascript:. */
export const lienSur = (l?: string) => (l && /^(https?:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(l.trim()) ? l.trim() : "");

const PUCE = /^(?:[-•*▪✓✔]|(\d+)[.)])\s+(.+)$/;
const TITRE = /^(#{1,3})\s+(.+)$/;

/** Texte sans marques de mise en forme (extraits courts, attributs alt). */
export const texteBrut = (t: string) =>
  t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|\*(?=\S)|(?<=\S)\*/g, "").replace(/^\s*(?:#{1,3}|[-•*▪✓✔]|\d+[.)])\s+/gm, "");

function enLigne(t: string, k: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\*(\S(?:.*?\S)?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let i = 0, n = 0, m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (m.index > i) out.push(t.slice(i, m.index));
    const key = `${k}.${n++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{enLigne(m[1], key)}</strong>);
    else if (m[2] !== undefined) out.push(<em key={key}>{m[2]}</em>);
    else {
      const href = lienSur(m[4]);
      out.push(href ? <a key={key} href={href} className="underline underline-offset-2" {...(/^https?:/i.test(href) && { target: "_blank", rel: "noopener noreferrer" })}>{m[3]}</a> : m[3]);
    }
    i = re.lastIndex;
  }
  if (i < t.length) out.push(t.slice(i));
  return out;
}

export function TexteRiche({ texte, alignement, className = "" }: { texte: string; alignement?: string; className?: string }) {
  const blocs: React.ReactNode[] = [];
  let para: string[] = [];
  let liste: { ordonnee: boolean; items: string[] } | null = null;
  const centre = alignement === "centre" || alignement === "droite";
  const fermer = () => {
    const k = `b${blocs.length}`;
    if (para.length) blocs.push(<p key={k}>{para.flatMap((l, j) => (j ? [<br key={`${k}br${j}`} />, ...enLigne(l, `${k}.${j}`)] : enLigne(l, `${k}.${j}`)))}</p>);
    else if (liste) {
      const Tag = liste.ordonnee ? "ol" : "ul";
      blocs.push(<Tag key={k} className={`${liste.ordonnee ? "list-decimal" : "list-disc"} ${centre ? "list-inside" : "pl-5"} space-y-1`}>{liste.items.map((it, j) => <li key={j}>{enLigne(it, `${k}.${j}`)}</li>)}</Tag>);
    }
    para = []; liste = null;
  };
  for (const brute of texte.replace(/\r/g, "").split("\n")) {
    const l = brute.trim();
    let m: RegExpExecArray | null;
    if (!l) { fermer(); continue; }
    if ((m = TITRE.exec(l))) {
      fermer();
      const niv = m[1].length;
      const Tag = niv === 1 ? "h3" : niv === 2 ? "h4" : "h5";
      blocs.push(<Tag key={`b${blocs.length}`} className={niv === 1 ? "text-xl font-bold" : niv === 2 ? "text-lg font-bold" : "font-semibold"}>{enLigne(m[2], `t${blocs.length}`)}</Tag>);
      continue;
    }
    if ((m = PUCE.exec(l))) {
      const ordonnee = m[1] !== undefined;
      if (para.length || (liste && liste.ordonnee !== ordonnee)) fermer();
      (liste ??= { ordonnee, items: [] }).items.push(m[2]);
      continue;
    }
    if (liste) fermer();
    para.push(l);
  }
  fermer();
  return <div className={`space-y-3 ${classeAlignement(alignement)} ${className}`}>{blocs}</div>;
}
