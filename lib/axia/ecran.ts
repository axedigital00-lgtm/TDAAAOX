// Stella voit la page ouverte : ses champs (libellé, valeur) partent avec la demande, et l'outil
// remplir_page propose des valeurs. Rien n'est écrit avant « Remplir la page » (AxiaBulle), et le
// marchand enregistre lui-même avec le bouton de la page. Sans import serveur.

export type Valeur = { libelle: string; valeur: string };
type ChampEcran = { libelle: string; type: string; valeur: string; options?: string[]; el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement };

const MARQUE = "REMPLIR_PAGE:";
const propre = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const cle = (l: string) => l.toLowerCase().replace(/[*:]/g, "").replace(/\s+/g, " ").trim();

export function nettoyerValeurs(brut: unknown): Valeur[] {
  return (Array.isArray(brut) ? brut : []).slice(0, 30).flatMap((c: any) => {
    const libelle = propre(c?.libelle, 120), valeur = String(c?.valeur ?? "").trim().slice(0, 5000);
    return libelle && valeur ? [{ libelle, valeur }] : [];
  });
}
export const resultatRemplissage = (v: Valeur[]) => `${MARQUE}${JSON.stringify(v)}\nLa proposition s'affiche sous ton message avec un bouton « Remplir la page ». Rien n'est encore rempli : dis en une phrase ce que tu proposes et attends son accord.`;

/** Valeurs proposées dans les résultats d'outils d'une réponse (les dernières), sinon null. */
export function remplissageDansActions(actions: string[] | undefined): Valeur[] | null {
  for (const a of [...(actions ?? [])].reverse()) {
    if (!a.startsWith(MARQUE)) continue;
    try { const v = nettoyerValeurs(JSON.parse(a.slice(MARQUE.length).split("\n")[0])); return v.length ? v : null; } catch { return null; }
  }
  return null;
}

/** Ce que Stella lit de la page (joint au contexte du message). Jamais de crochet : il fermerait le contexte. */
export function decrireEcran(titre: string, champs: Omit<ChampEcran, "el">[]): string {
  const lignes = champs.map((c) => `« ${c.libelle} »${c.options ? ` (choix : ${c.options.join(", ")})` : c.type === "texte" ? "" : ` (${c.type})`} = ${c.valeur ? `"${propre(c.valeur, 300)}"` : "vide"}`);
  return `${titre ? `Titre : ${titre}. ` : ""}${lignes.length ? `Champs affichés : ${lignes.join(" ; ")}.` : "Aucun champ à remplir sur cette page."}`.replace(/[[\]]/g, " ").slice(0, 6000);
}

// ─── Navigateur ──────────────────────────────────────────────────────────────
// Secrets et coordonnées de paiement : ni lus, ni remplis.
const SECRET = /mot de passe|password|cl[ée] (api|secr)|secret|jeton|token|iban|carte bancaire|code pin/i;

function libelleDe(el: ChampEcran["el"]): string {
  const direct = el.labels?.[0]?.innerText || el.getAttribute("aria-label");
  if (direct?.trim()) return propre(direct, 120);
  // Beaucoup de formulaires posent le <label> juste au-dessus, sans le relier.
  for (let n: HTMLElement | null = el.parentElement, i = 0; n && i < 3; n = n.parentElement, i++) {
    const l = [...n.querySelectorAll("label")].filter((x) => x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    if (l?.innerText.trim()) return propre(l.innerText, 120);
  }
  return propre((el as HTMLInputElement).placeholder, 120);
}

function champsEcran(): ChampEcran[] {
  const vus = new Set<string>();
  return [...document.querySelectorAll<ChampEcran["el"]>(".axd-content input, .axd-content textarea, .axd-content select")].flatMap((el): ChampEcran[] => {
    const t = el.type;
    if (el.disabled || (el as HTMLInputElement).readOnly || ["hidden", "password", "file", "radio", "submit", "button", "color", "range"].includes(t) || !el.getClientRects().length) return [];
    const libelle = libelleDe(el);
    if (!libelle || SECRET.test(libelle) || vus.has(cle(libelle))) return [];
    vus.add(cle(libelle));
    if (el instanceof HTMLSelectElement) return [{ el, libelle, type: "choix", valeur: el.selectedOptions[0]?.text ?? "", options: [...el.options].map((o) => propre(o.text, 60)).filter(Boolean).slice(0, 30) }];
    if (t === "checkbox") return [{ el, libelle, type: "oui/non", valeur: (el as HTMLInputElement).checked ? "oui" : "non" }];
    return [{ el, libelle, type: t === "number" ? "nombre" : "texte", valeur: el.value }];
  }).slice(0, 40);
}

export const lireEcran = () => decrireEcran(propre(document.querySelector<HTMLElement>(".axd-content h1")?.innerText, 120), champsEcran());

/** Écrit les valeurs dans la page, comme si le marchand les tapait. Renvoie les libellés remplis. */
export function remplirEcran(valeurs: Valeur[]): string[] {
  const champs = champsEcran(), faits: string[] = [];
  for (const v of valeurs) {
    const c = champs.find((x) => cle(x.libelle) === cle(v.libelle));
    if (!c) continue;
    const { el } = c;
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      if (el.checked !== /^(oui|true|1)$/i.test(v.valeur)) el.click();
    } else {
      const choisi = el instanceof HTMLSelectElement ? [...el.options].find((o) => cle(o.text) === cle(v.valeur) || o.value === v.valeur)?.value : v.valeur;
      if (choisi === undefined) continue;
      // Passe par l'accesseur natif : React ignore une affectation directe de el.value.
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, choisi);
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    }
    faits.push(c.libelle);
  }
  return faits;
}
