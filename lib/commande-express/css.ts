// CSS personnalisé du formulaire Releasit : règles simples sur les classes du formulaire seulement.
// Aucune adresse, importation ni règle globale : le style ne peut ni sortir du formulaire ni charger un fichier.
const INTERDIT = /url\s*\(|@|expression|javascript|behavior|-moz-binding|image-set|\\|<|position\s*:\s*fixed|content\s*:/i;

export function nettoyerCss(brut: unknown): string {
  if (typeof brut !== "string") return "";
  const css = brut.slice(0, 4000).replace(/\/\*[\s\S]*?\*\//g, "");
  const regles: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selecteurs = m[1].split(",").map((s) => s.trim()).filter((s) => /^\.axce-[a-z]+([\s>+~.:a-z0-9()-]*)$/i.test(s));
    const corps = m[2].split(";").map((d) => d.trim()).filter((d) => /^[a-z-]+\s*:\s*[^:]+$/i.test(d) && !INTERDIT.test(d));
    if (selecteurs.length && corps.length && selecteurs.length === m[1].split(",").length && !INTERDIT.test(m[1])) regles.push(`${selecteurs.join(",")}{${corps.join(";")}}`);
  }
  return regles.join("\n");
}
