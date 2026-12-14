// L'étoile scintillante (✨ ✦ 🌟…) fait « généré par IA » : elle n'apparaît jamais dans ce que Stella crée
// (décision du fondateur, 14/12). Appliqué à toutes les réponses des modèles (lib/llm-client.ts).
const ETOILES = "✨✦✧❇✴🌟💫";

/** Texte ou JSON d'un modèle sans étoile : icône seule → « ✓ », séparateur → « • », en tête → retirée. */
export function sansEtoileIA(t: string): string {
  if (!new RegExp(`[${ETOILES}]`, "u").test(t)) return t;
  return t
    .replace(new RegExp(`(["'>])\\s*[${ETOILES}]\\uFE0F?\\s*(?=["'<])`, "gu"), "$1✓")
    .replace(new RegExp(`(?<=[^\\s"'>\`]) +[${ETOILES}]\\uFE0F? +(?=[^\\s"'<\`])`, "gu"), " • ")
    .replace(new RegExp(` ?[${ETOILES}]\\uFE0F?(?=[\\s"'<\`.,!]|$) ?|[${ETOILES}]\\uFE0F?`, "gu"), "");
}

/** Arguments d'un appel d'outil (contenu de sections, textes, HTML…). */
export const argumentsSansEtoile = <T,>(a: T): T => JSON.parse(sansEtoileIA(JSON.stringify(a ?? {})));
